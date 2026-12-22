"""
Catalog builder for the FILMS dataset.

Reads the file information and writes a language-first catalog.json that the website uses
to build its download table.
"""

import json
import pandas as pd
import re
import sys
from pathlib import Path

from iso2full import ISO2FULL


V2REPOS = {
    "1": "sarachilson/FILMS-Corpus",
    "2": "elisavetas/FILMS-Dataset",
}

SCRIPT_DIR = Path(__file__).resolve().parent

# DEFAULT_RELEASES_FOLDER = SCRIPT_DIR.parents[1] / "films_v2_os2024_git_release"
DEFAULT_CATALOG_FILE = SCRIPT_DIR.parents[0] / "assets" / "catalog.json"

RESOURCE_LEVELS = {
    "Very High": "Very high resource",
    "High": "High resource",
    "Medium": "Medium resource",
    "Low": "Low resource",
}

PRON_FORMATS = {
    "one_col-all": "One column, all pronunciations",
    "one_col-default": "One column, one default pronunciation",
    "multi_col-dialect": "Several columns, one per dialect",
    "multi_col-phonology": "Several columns, /phonemic/ and [phonetic] transcriptions",
}

# e.g. v2.0.0-base-very-high-1, v2.0.0-ling-info-medium, v1.0.0
RELEASE_RE = re.compile(
    r"^v(?P<version>\d+\.\d+\.\d+)(?:-(?P<branch>base|ling-info))?"
    r"(?:-(?P<level>very-high|high|medium|low)(?:-\d+)?$)?"
)

# e.g. german.de.word.annotated.pron-one_col-all.filtered_by_pron.spell_checked.zipf_4.tsv
#      korean.ko.character_bigram.raw.100000.xlsx
FILE_RE = re.compile(
    r"^(?P<name>[^.]+)"
    r"\.(?P<iso>[^.]+)"
    r"\.(?P<data_type>word|character_[a-z]+)"
    r"(?:\.annotated)?"
    r"(?P<processing_raw>\.raw)?"
    r"(?P<cleaned>\.cleaned)?"
    r"(?:\.pron-(?P<pron>[a-z]+_col-[a-z]+))?"
    r"(?:\.filtered_by_pron)?"
    r"(?P<spell>\.spell_checked)?"
    r"(?:\.zipf_(?P<zipf>\d+))?"
    r"(?:\.(?P<cutoff>\d+))?"
    r"\.(?P<format>txt|tsv|xlsx)$"
)



def parse_release(release):
    """Returns (branch, resource_level) from a release tag, or None."""
    match = RELEASE_RE.match(release)
    if not match:
        return None, None, None
    version = match["version"]
    branch = match["branch"].replace("-", "_") if match["branch"] else None
    resource_level = match["level"].replace("-", "_") if match["level"] else None
    return version, branch, resource_level


def parse_filename(file):
    """Parses a data file name into its catalog fields, or None."""
    match = FILE_RE.match(file)
    if not match:
        return None

    processing = "raw" if match["processing_raw"] else "filtered"

    iso = match["iso"]
    cleaned = bool(match["cleaned"])
    if cleaned and iso == "uk":
        cleaned = "Russian excerpts manually removed"

    if match["pron"] and match["pron"] not in PRON_FORMATS:
        return None

    return {
        "name": match["name"],
        "iso": iso,
        "data_type": match["data_type"],
        "processing": processing,
        "pron_format": match["pron"],
        "cleaned": cleaned,
        "spell_checked": bool(match["spell"]),
        "zipf_min": int(match["zipf"]) if match["zipf"] else None,
        "cutoff": int(match["cutoff"]) if match["cutoff"] else None,
        "format": "tsv" if match["format"] == "txt" else match["format"],
    }


def collect_catalog(file_data, with_hashes=True):
    """Collects the catalog from the releases folder; returns (catalog, errors)."""

    errors = []
    languages = {}

    df = pd.read_csv(file_data, sep="\t", keep_default_na=False)

    for _, row in df.iterrows():
        github_path = row["github_path"]
        release, file_name = github_path.split("/")

        size_bytes = row["size_bytes"]
        sha256 = row["sha256"] if with_hashes else None
        token_num = None if row["token_num"] == "None" else int(row["token_num"])
        type_num = None if row["type_num"] == "None" else int(row["type_num"])
        resource_level = row["resource_level"]

        version, branch, _ = parse_release(release)
        if version is None:
            errors.append(f"Failed to parse release: {release}")
            continue
        elif version.split(".")[0] == "1":
            branch = "base"

        fields = parse_filename(file_name)

        if fields is None:
            errors.append(f"Failed to parse file name: {file_name}")
            continue

        iso = fields["iso"]

        language = languages.setdefault(iso, {
            "iso_code": iso,
            "full_name": ISO2FULL.get(iso, fields["name"].replace("_", " ").capitalize()),
            "branches": {},
        })

        entry = {
            "version": version,
            "file": file_name,
            "processing": fields["processing"],
            "pron_format": fields["pron_format"],
            "cleaned": fields["cleaned"],
            "spell_checked": fields["spell_checked"],
            "zipf_min": fields["zipf_min"],
            "cutoff": fields["cutoff"],
            "format": fields["format"],
            "size_bytes": size_bytes,
            "sha256": sha256,
            "release": release,
            "url": f"https://github.com/{V2REPOS[version.split('.')[0]]}/releases/download/{release}/{file_name}",
            "backup_url": None,
            "resource_level": resource_level,
            "token_num": token_num,
            "type_num": type_num
        }
        language["branches"].setdefault(branch, {}).setdefault(
            fields["data_type"], []
        ).append(entry)

    def _parse_version(v):
        return tuple(int(x) for x in v.split('.'))

    for language in languages.values():
        for data_types in language["branches"].values():
            for entries in data_types.values():
                entries.sort(key=lambda e: (e["version"], e["processing"], e["pron_format"] or "", e["format"], e["file"]), 
                             reverse=True)
                entries.sort(key=lambda e: (
                            tuple(-x for x in _parse_version(e["version"])), 
                            e["processing"], 
                            e["pron_format"] or "", 
                            e["format"], 
                            e["file"]
                        ))

    catalog = {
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
    file_data = "scripts/file_data.tsv"
    catalog, errors = collect_catalog(file_data, with_hashes=True)
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    if errors:
        sys.exit(1)

    save_catalog(catalog, DEFAULT_CATALOG_FILE)
    total = sum(
        len(entries)
        for language in catalog["languages"]
        for data_types in language["branches"].values()
        for entries in data_types.values()
    )
    print(f"Wrote {total} files for {len(catalog['languages'])} languages to {DEFAULT_CATALOG_FILE}")


if __name__ == "__main__":
    main()

