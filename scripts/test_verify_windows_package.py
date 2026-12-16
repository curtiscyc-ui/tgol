import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from verify_windows_package import REQUIRED, verify_package


class VerifyPackageTests(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory()
        self.addCleanup(self.scratch.cleanup)
        self.package = Path(self.scratch.name)
        self.rows = []
        for name in sorted(REQUIRED | {"dist/assets/entry.js", "dist/assets/entry.css"}):
            data = (b'<script src="/assets/entry.js"></script><link href="/assets/entry.css">'
                    if name == "dist/index.html" else b"Fictional package fixture")
            path = self.package / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            self.rows.append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        self.write_manifest()

    def write_manifest(self, flavor='personal-with-optional-shared-projects'):
        manifest = {
            "schemaVersion": 1, "platform": "windows-x64",
            "flavor": flavor,
            "webSource": {"sha256": "a" * 64}, "files": self.rows,
        }
        (self.package / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    def test_accepts_matching_package(self):
        self.assertEqual(verify_package(self.package), len(self.rows))

    def test_personal_release_rejects_sharing_fixture(self):
        with self.assertRaisesRegex(ValueError, "flavor"):
            verify_package(self.package, "personal-only")
        self.write_manifest("personal-only")
        self.assertEqual(verify_package(self.package, "personal-only"), len(self.rows))
        with self.assertRaisesRegex(ValueError, "flavor"):
            verify_package(self.package, "personal-with-optional-shared-projects")

    def test_rejects_extra_and_missing_files(self):
        extras = self.package / "dist/assets/stale.js"
        extras.write_bytes(b"old")
        with self.assertRaisesRegex(ValueError, "extra .*stale"):
            verify_package(self.package)
        extras.unlink()
        (self.package / "dist/assets/entry.js").unlink()
        with self.assertRaisesRegex(ValueError, "missing .*entry"):
            verify_package(self.package)

    def test_rejects_same_size_changed_content(self):
        (self.package / "dist/assets/entry.js").write_bytes(b"X" * len(b"Fictional package fixture"))
        with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
            verify_package(self.package)

    def test_rejects_duplicate_manifest_entries(self):
        self.rows.append(dict(self.rows[0], path=self.rows[0]["path"].upper()))
        self.write_manifest()
        with self.assertRaisesRegex(ValueError, "duplicate manifest filename"):
            verify_package(self.package)

    def test_validates_entry_references_even_if_hashes_match(self):
        name = "dist/index.html"
        data = (self.package / name).read_bytes().replace(b"entry.js", b"wrong.js")
        (self.package / name).write_bytes(data)
        next(row for row in self.rows if row["path"] == name)["sha256"] = hashlib.sha256(data).hexdigest()
        self.write_manifest()
        with self.assertRaisesRegex(ValueError, "unlisted asset"):
            verify_package(self.package)


if __name__ == "__main__":
    unittest.main()
