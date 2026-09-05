"""Public catalog/media tests using temporary data and a real local HTTP server."""
import copy
import hashlib
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest.mock import patch
import app

class PublicationAPITest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root/"public").mkdir(); (self.root/"media").mkdir()
        self.body = b"%PDF-1.4\nfixture\n%%EOF"
        sha = hashlib.sha256(self.body).hexdigest()
        self.asset = {"id":"100","filename":"ประกาศ.pdf","sha256":sha,"storage":sha+".pdf",
                      "mime":"application/pdf","size":len(self.body),"url":"/api/public/media/"+"a"*32+"/100"}
        (self.root/"media"/self.asset["storage"]).write_bytes(self.body)
        self.catalog = {"schema_version":1,"news":[{"id":"a"*32,"title":"Fixture","blocks":[{"content":"text"}],"media":[self.asset]}],"changelog":[]}
        self.write_catalog()
        self.paths = patch.multiple(app, PUBLICATIONS_ROOT=self.root,CATALOG_PATH=self.root/"public/catalog.json")
        self.paths.start()
        self.server=app.make_server("127.0.0.1",0)
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True); self.thread.start()
        self.origin=f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()
        self.paths.stop(); self.tmp.cleanup()

    def write_catalog(self):
        (self.root/"public/catalog.json").write_text(json.dumps(self.catalog))

    def get(self,path,method="GET"):
        try:
            response=urllib.request.urlopen(urllib.request.Request(self.origin+path,method=method),timeout=3)
        except urllib.error.HTTPError as error:
            response=error
        with response:
            return response.status,response.headers,response.read()

    def test_catalog_and_pdf_head_match_get(self):
        code,headers,body=self.get(self.asset["url"])
        self.assertEqual((code,body),(200,self.body))
        self.assertEqual(headers["Cache-Control"],"no-store")
        self.assertTrue(headers["Content-Disposition"].startswith("attachment;"))
        code,headers,body=self.get(self.asset["url"],"HEAD")
        self.assertEqual((code,body),(200,b""))
        self.assertEqual(int(headers["Content-Length"]),len(self.body))
        self.assertEqual(self.get("/api/public/changelog")[0],200)

    def test_old_media_link_revoked_immediately_on_catalog_removal(self):
        self.catalog["news"]=[]; self.write_catalog()
        self.assertEqual(self.get(self.asset["url"])[0],404)
        self.assertEqual(self.get(self.asset["url"],"HEAD")[0],404)

    def test_catalog_missing_or_invalid_never_serves_stale_media(self):
        (self.root/"public/catalog.json").unlink()
        self.assertEqual(self.get(self.asset["url"])[0],503)
        (self.root/"public/catalog.json").write_text("{}")
        self.assertEqual(self.get("/api/public/catalog")[0],503)

    def test_symlink_and_modified_binary_denied(self):
        media=self.root/"media"/self.asset["storage"]
        media.write_bytes(b"x"*len(self.body))
        self.assertEqual(self.get(self.asset["url"])[0],503)
        media.unlink(); media.symlink_to(self.root/"public/catalog.json")
        self.assertEqual(self.get(self.asset["url"])[0],503)

    def test_traversal_and_writes_denied(self):
        for path in ["/api/public/media/../../private/publications.sqlite3",
                     "/api/public/media/"+"a"*32+"/%2e%2e","/api/private","/api/public/media/nope/100"]:
            self.assertEqual(self.get(path)[0],404)
        for method in ("POST","PUT","DELETE","PATCH"):
            self.assertEqual(self.get("/api/public/catalog",method)[0],405)

    def test_media_belongs_to_requested_publication(self):
        self.assertEqual(self.get(self.asset["url"].replace("a"*32,"b"*32))[0],404)

    def test_bad_catalog_media_path_fails_closed(self):
        self.catalog["news"][0]["media"][0]["storage"]="../private/file.pdf"; self.write_catalog()
        self.assertEqual(self.get(self.asset["url"])[0],503)
