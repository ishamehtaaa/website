"""Import the recipe candidates from one Google Drive export into the website."""

import argparse
from pathlib import Path, PurePosixPath
import re
import subprocess
from tempfile import TemporaryDirectory


def main():
    website = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", help="Dated Meta folder at the root of My Drive")
    parser.add_argument("--remote", default="instagram")
    parser.add_argument("--extractor", type=Path, default=website.parent / "instagram")
    args = parser.parse_args()
    if not re.fullmatch(r"meta-[\w-]+", args.folder):
        parser.error("folder must be a dated Meta folder name, without slashes")
    if not re.fullmatch(r"[\w-]+", args.remote):
        parser.error("remote must be an rclone remote name, without a colon")

    source = f"{args.remote}:{args.folder}"
    paths = subprocess.check_output(
        ["rclone", "lsf", source, "--recursive", "--files-only",
         "--include", "**/your_instagram_activity/saved/saved_posts.json"],
        text=True,
        timeout=120,
    ).splitlines()
    posts = [
        path for path in paths
        if PurePosixPath(path).parts[-3:] == ("your_instagram_activity", "saved", "saved_posts.json")
    ]
    if len(posts) != 1:
        parser.error(f"expected one Instagram saved-post file in {args.folder}; found {len(posts)}")

    with TemporaryDirectory(prefix="instagram-recipes-") as temporary:
        activity = Path(temporary) / "your_instagram_activity"
        saved = activity / "saved"
        saved.mkdir(parents=True)
        with (saved / "saved_posts.json").open("wb") as output:
            subprocess.run(["rclone", "cat", f"{source}/{posts[0]}"], stdout=output, check=True, timeout=120)
        batch = Path(temporary) / "batch"
        subprocess.run(["python3", "recipes.py", str(activity), str(batch)], cwd=args.extractor, check=True)
        subprocess.run(["node", "scripts/import-recipes.mjs", str(batch)], cwd=website, check=True)


if __name__ == "__main__":
    main()
