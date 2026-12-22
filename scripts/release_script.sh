
#!/usr/bin/env bash
# Creates one DRAFT GitHub release per release folder; publish them manually after review.
# Usage: ./release_script.sh [path/to/releases_folder]
set -euo pipefail

REPO="elisavetas/FILMS-Dataset"
RELEASES_DIR="${1:-../../films_v2_os2024_git_release}"

if [[ ! -d "$RELEASES_DIR" ]]; then
	echo "Releases folder not found: $RELEASES_DIR (pass its path as the first argument)" >&2
	exit 1
fi

shopt -s nullglob
release_dirs=("$RELEASES_DIR"/v*/)
if [[ ${#release_dirs[@]} -eq 0 ]]; then
	echo "No release folders (v*) found in: $RELEASES_DIR" >&2
	exit 1
fi

for release_dir in "${release_dirs[@]}"; do
	if [[ "$release_dir" != *v2.0.0-ling-info-very-high* ]]; then
		echo "Skipping $release_dir as it does not match the target release."
		continue
	fi

	release_name=$(basename "$release_dir")
	pattern='^v([0-9]+\.[0-9]+\.[0-9]+)-(base|ling-info)-(very-high-1|very-high-2|very-high|high|medium|low)$'
	if [[ ! "$release_name" =~ $pattern ]]; then
		echo "Skipping unrecognised folder: $release_name" >&2
		continue
	fi
	version="v${BASH_REMATCH[1]}"
	dataset_branch="${BASH_REMATCH[2]}"
	resource_level="${BASH_REMATCH[3]}"

	if [ "$dataset_branch" == "base" ]; then
		dataset_branch="base dataset"
	elif [ "$dataset_branch" == "ling-info" ]; then
		dataset_branch="dataset with linguistic annotations"
	fi

	if [ "$resource_level" == "very-high-1" ]; then
		resource_level="very high resource languages (over 800 mil. tokens)"
	elif [ "$resource_level" == "very-high-2" ]; then
		resource_level="very high resource languages (between 30 mil. and 800 mil. tokens)"
	elif [ "$resource_level" == "very-high" ]; then
		resource_level="very high resource languages (over 30 mil. tokens)"
	elif [ "$resource_level" == "high" ]; then
		resource_level="high resource languages (between 16 mil. and 30 mil. tokens)"
	elif [ "$resource_level" == "medium" ]; then
		resource_level="medium resource languages (between 1 mil. and 16 mil. tokens)"
	elif [ "$resource_level" == "low" ]; then
		resource_level="low resource languages (under 1 mil. tokens)"
	fi

	notes="FILMS $version, $dataset_branch, $resource_level"

	# Drafts are not found by `gh release view`, so look the release up through the API.
	release_id=$(gh api "repos/$REPO/releases" --paginate \
		--jq ".[] | select(.tag_name == \"$release_name\") | .id" | head -n 1)

	if [[ -z "$release_id" ]]; then
		echo "Creating draft release $release_name ..."
		gh release create "$release_name" --repo "$REPO" \
		  --title "$release_name" --notes "$notes" --draft
		release_id=$(gh api "repos/$REPO/releases" --paginate \
			--jq ".[] | select(.tag_name == \"$release_name\") | .id" | head -n 1)
	else
		echo "Release $release_name already exists (id $release_id), uploading missing files ..."
	fi

	mapfile -t uploaded < <(gh api "repos/$REPO/releases/$release_id/assets" --paginate --jq '.[].name')

	pending=()
	for path in "$release_dir"*; do
		[[ -f "$path" ]] || continue
		name=$(basename "$path")
		if ! printf '%s\n' "${uploaded[@]}" | grep -qxF -- "$name"; then
			pending+=("$path")
		fi
	done
	echo "$release_name: ${#pending[@]} of $(find "$release_dir" -maxdepth 1 -type f | wc -l) files to upload"

	batch_size=20
	for ((i = 0; i < ${#pending[@]}; i += batch_size)); do
		batch=("${pending[@]:i:batch_size}")
		for attempt in 1 2 3; do
			if gh release upload "$release_name" "${batch[@]}" --repo "$REPO" --clobber; then
				break
			fi
			if [[ $attempt -eq 3 ]]; then
				echo "Upload failed for a batch in $release_name; rerun the script to resume." >&2
				exit 1
			fi
			echo "Retrying batch (attempt $((attempt + 1))) ..." >&2
			sleep 5
		done
	done
done