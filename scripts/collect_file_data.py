import os, hashlib
from pathlib import Path
import pandas as pd


RELEASE_PATH = "../films_git_release/"
SAVE_PATH = "assets/tsv"


def sha256_of(path, chunk_size=1024 * 1024):
    """Returns the SHA-256 checksum of a file, read in chunks."""
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(chunk_size):
            digest.update(chunk)
    return digest.hexdigest()


def _resource_level(token_num):
    if token_num is None:
        return None
    elif token_num >= 30e6:
        return "Very High"
    elif token_num >= 16e6:
        return "High"
    elif token_num >= 1e6:
        return "Medium"
    else:
        return "Low"


def collect_file_data():

    file2tok = {}
    file2resource = {}
    data = {}

    for release_folder in os.listdir(RELEASE_PATH):
        release_folder_path = os.path.join(RELEASE_PATH, release_folder)
        for file in os.listdir(release_folder_path):
            if not file.endswith(".txt") and not file.endswith(".tsv") and not file.endswith(".xlsx"):
                continue

            file_path = os.path.join(release_folder_path, file)
            github_path = f"{release_folder}/{file}"
            print(f"Processing file: {github_path}")

            data[github_path] = {
                "path": github_path,
                "size_bytes": Path(file_path).stat().st_size,
                "sha256": sha256_of(file_path)
            }

            if file.endswith(".txt") or file.endswith(".tsv"):
                file_base = ".".join(file.split(".")[:-1])

                df = pd.read_csv(file_path, sep="\t", keep_default_na=False)

                if "Frequency" not in df.columns:
                    print(f"Skipping file {file} as it does not contain 'Frequency' column")
                    continue

                token_num = df["Frequency"].sum()
                type_num = len(df)

                file2tok.setdefault(release_folder, {})
                file2tok[release_folder][file_base] = {
                    "token_num": token_num,
                    "type_num": type_num
                }

                if "word" in file:
                    file2resource.setdefault(release_folder, {})
                    file_cluster = ".".join(file.split(".")[0:2]) + "." + ("raw" if "raw" in file else "filtered")
                    file2resource[release_folder][file_cluster] = _resource_level(token_num)


    data_rows = []
    
    for file_path, info in data.items():
        if file_path.endswith(".txt") or file_path.endswith(".tsv") or file_path.endswith(".xlsx"):
            file_name = os.path.basename(file_path)
            file_name_base = ".".join(file_name.split(".")[:-1])
            release = info["path"].split("/")[0]

            if "100000" in file_name:
                token_num = None
                type_num = None
            else:
                token_num = file2tok[release][file_name_base]["token_num"]
                type_num = file2tok[release][file_name_base]["type_num"]

            file_cluster = ".".join(file_name.split(".")[0:2]) + "." + ("raw" if "raw" in file_name else "filtered")
            print("Getting resource level for", release, file_cluster, file_name)
            resource_level = file2resource[release][file_cluster]

            row = (
                info["path"], 
                info["size_bytes"], 
                info["sha256"],
                token_num,
                type_num,
                resource_level
            )
            data_rows.append(row)
        else:
            continue

    with open(os.path.join(SAVE_PATH, "file_data.tsv"), "w") as f:
        f.write("github_path\tsize_bytes\tsha256\ttoken_num\ttype_num\tresource_level\n")
        for data_row in data_rows:
            row2str = '\t'.join(map(str, data_row))
            f.write(f"{row2str}\n")



if __name__ == "__main__":
    collect_file_data()
