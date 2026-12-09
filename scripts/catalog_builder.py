"""
Catalog builder for the FILMS dataset.

Reads the release folders (one folder per GitHub release tag, with the release
assets inside) and writes a language-first catalog.json that the website uses
to build its download table.
"""

import argparse
import hashlib
import json
import pandas as pd
import re
import sys
from pathlib import Path

from iso2full import ISO2FULL

VERSION = "2.0.0"
REPO = "elisavetas/FILMS-Dataset"

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_RELEASES_FOLDER = SCRIPT_DIR.parents[1] / "films_v2_os2024_git_release"
DEFAULT_CATALOG_FILE = SCRIPT_DIR.parents[0] / "assets" / "catalog.json"

RESOURCE_LEVELS = {
    "very_high": "Very high resource",
    "high": "High resource",
    "medium": "Medium resource",
    "low": "Low resource",
}

PRON_FORMATS = {
    "one_col-all": "One column, all pronunciations",
    "one_col-default": "One column, one default pronunciation",
    "multi_col-dialect": "Several columns, one per dialect",
    "multi_col-phonology": "Several columns, /phonemic/ and [phonetic] transcriptions",
}

# e.g. v2.0.0-base-very-high-1, v2.0.0-ling-info-medium
RELEASE_RE = re.compile(
    r"^v(?P<version>\d+\.\d+\.\d+)-(?P<branch>base|ling-info)"
    r"-(?P<level>very-high|high|medium|low)(?:-\d+)?$"
)

# e.g. german.de.word.annotated.pron-one_col-all.filtered_by_pron.spell_checked.zipf_4.tsv
#      korean.ko.character_bigram.raw.100000.xlsx
FILE_RE = re.compile(
    r"^(?P<name>[^.]+)\.(?P<iso>[^.]+)\.(?P<data_type>word|character_[a-z]+)"
    r"(?:\.annotated)?"
    r"(?:\.pron-(?P<pron>[a-z]+_col-[a-z]+))?"
    r"\.(?P<processing>raw|filtered_by_pron)"
    r"(?P<spell>\.spell_checked)?"
    r"(?:\.zipf_(?P<zipf>\d+))?"
    r"(?:\.(?P<cutoff>\d+))?"
    r"\.(?P<format>tsv|xlsx)$"
)


def sha256_of(path, chunk_size=1024 * 1024):
    """Returns the SHA-256 checksum of a file, read in chunks."""
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def parse_release(release):
    """Returns (branch, resource_level) from a release tag, or None."""
    match = RELEASE_RE.match(release)
    if not match:
        return None
    branch = match["branch"].replace("-", "_")
    return branch, match["level"].replace("-", "_")


def parse_filename(file):
    """Parses a data file name into its catalog fields, or None."""
    match = FILE_RE.match(file)
    if not match:
        return None

    filtered = match["processing"] == "filtered_by_pron"
    if filtered != (match["zipf"] is not None):
        return None
    if not filtered and (match["pron"] or match["spell"]):
        return None
    if match["pron"] and match["pron"] not in PRON_FORMATS:
        return None

    return {
        "name": match["name"],
        "iso": match["iso"],
        "data_type": match["data_type"],
        "processing": "filtered" if filtered else "raw",
        "pron_format": match["pron"],
        "spell_checked": bool(match["spell"]) if filtered else None,
        "zipf_min": int(match["zipf"]) if filtered else None,
        "cutoff": int(match["cutoff"]) if match["cutoff"] else None,
        "format": match["format"],
    }


def get_resource_levels(raw_stats=SCRIPT_DIR.parents[0] / "assets" / "tsv" / "raw_stats.tsv",
                        filtered_stats=SCRIPT_DIR.parents[0] / "assets" / "tsv" / "filtered_stats.tsv"):
    resource_levels = {}

    for label, file in zip(["raw", "filtered"], [raw_stats, filtered_stats]):

        df = pd.read_csv(file, sep="\t", keep_default_na=False,
                        usecols=["Language", "Resource level"])

        for i, row in df.iterrows():
            iso = row["Language"].split("-")[-1]
            resource_levels.setdefault(iso, {})
            resource_levels[iso][label] = row["Resource level"]

    return resource_levels



def collect_catalog(releases_folder, with_hashes=True):
    """Collects the catalog from the releases folder; returns (catalog, errors)."""
    releases_folder = Path(releases_folder)
    errors = []
    languages = {}
    seen_files = {}

    resource_levels = get_resource_levels()

    release_paths = sorted(p for p in releases_folder.iterdir() if p.is_dir())
    for release_path in release_paths:
        release = release_path.name
        parsed_release = parse_release(release)
        if parsed_release is None:
            errors.append(f"Unrecognised release folder name: {release}")
            continue
        branch, _ = parsed_release

        files = sorted(p for p in release_path.iterdir() if p.is_file())

        for position, path in enumerate(files, start=1):
            file = path.name
            fields = parse_filename(file)
            if fields is None:
                errors.append(f"{release}/{file}: file name does not match the expected pattern.")
                continue
            if file in seen_files:
                errors.append(f"{file} appears in both {seen_files[file]} and {release}.")
            seen_files[file] = release

            iso = fields["iso"]
            language = languages.setdefault(iso, {
                "iso_code": iso,
                "full_name": ISO2FULL.get(iso, fields["name"].replace("_", " ").capitalize()),
                # "resource_level": resource_level,
                "branches": {},
            })
            # if language["resource_level"] != resource_level:
            #     errors.append(
            #         f"{iso} is '{language['resource_level']}' in one release but "
            #         f"'{resource_level}' in {release}."
            #     )

            if with_hashes:
                print(f"[{release}] {position}/{len(files)} {file}", file=sys.stderr)

            entry = {
                "file": file,
                "processing": fields["processing"],
                "pron_format": fields["pron_format"],
                "spell_checked": fields["spell_checked"],
                "zipf_min": fields["zipf_min"],
                "cutoff": fields["cutoff"],
                "format": fields["format"],
                "size_bytes": path.stat().st_size,
                "sha256": sha256_of(path) if with_hashes else None,
                "release": release,
                "url": f"https://github.com/{REPO}/releases/download/{release}/{file}",
                "backup_url": None,
                "resource_level": resource_levels.get(iso, {}).get(fields["processing"]),
            }
            language["branches"].setdefault(branch, {}).setdefault(
                fields["data_type"], []
            ).append(entry)

    for language in languages.values():
        for data_types in language["branches"].values():
            for entries in data_types.values():
                entries.sort(key=lambda e: (e["processing"], e["pron_format"] or "", e["format"], e["file"]))

    catalog = {
        "version": VERSION,
        "resource_levels": RESOURCE_LEVELS,
        "pron_formats": PRON_FORMATS,
        "languages": sorted(languages.values(), key=lambda l: l["full_name"]),
    }
    return catalog, errors


def save_catalog(catalog, catalog_file):
    """Saves the catalog to a JSON file."""
    with open(catalog_file, "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main():
    parser = argparse.ArgumentParser(description="Build the FILMS dataset catalog.")
    parser.add_argument("releases_folder", nargs="?", default=DEFAULT_RELEASES_FOLDER)
    parser.add_argument("-o", "--output", default=DEFAULT_CATALOG_FILE)
    parser.add_argument("--skip-hash", action="store_true", help="leave sha256 empty (much faster)")
    args = parser.parse_args()

    catalog, errors = collect_catalog(args.releases_folder, with_hashes=not args.skip_hash)
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    if errors:
        sys.exit(1)

    save_catalog(catalog, args.output)
    total = sum(
        len(entries)
        for language in catalog["languages"]
        for data_types in language["branches"].values()
        for entries in data_types.values()
    )
    print(f"Wrote {total} files for {len(catalog['languages'])} languages to {args.output}")


if __name__ == "__main__":
    main()

