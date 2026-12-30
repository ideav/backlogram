"""Offline XSD 1.0 validator. Frames on stdin are length-prefixed XML bytes."""
import html
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit, unquote

from lxml import etree as xml


class LocalOnly(xml.Resolver):
    def __init__(self, folder):
        self.folder = folder

    def resolve(self, url, public_id, context):
        uri = urlsplit(url)
        if uri.scheme not in ("", "file") or uri.netloc or uri.query or uri.fragment:
            raise ValueError("External resource")
        path = unquote(uri.path)
        if sys.platform == "win32" and re.match(r"^/[a-zA-Z]:/", path):
            path = path[1:]
        if path.startswith(("//", "\\")):
            raise ValueError("Network path")
        target = (self.folder / path).resolve(strict=True)
        if not target.is_relative_to(self.folder) or target.suffix != ".xsd":
            raise ValueError("Unexpected resource")
        return self.resolve_string(target.read_bytes(), context, base_url=target.as_uri())


def parser(folder):
    p = xml.XMLParser(no_network=True, load_dtd=False, resolve_entities=False, huge_tree=False)
    p.resolvers.add(LocalOnly(folder))
    return p


def load_schema(folder, version):
    path = (folder / (version + ".xsd")).resolve(strict=True)
    if not path.is_relative_to(folder):
        raise ValueError("Schema outside folder")
    node = xml.fromstring(path.read_bytes(), parser(folder), base_url=path.as_uri())
    if node.getroottree().docinfo.doctype or node.get("version", version) != version:
        raise ValueError("Unexpected schema version")
    return xml.XMLSchema(node)


def validate(folder):
    schemas = {}
    source = sys.stdin.buffer
    number = 0
    remaining = 16 * 1024 * 1024
    while header := source.read(4):
        number += 1
        size = int.from_bytes(header, "big")
        remaining -= size
        if len(header) != 4 or not size or remaining < 0 or number > 64:
            return "size"
        data = source.read(size)
        if len(data) != size:
            return "size"
        try:
            root = xml.fromstring(data, parser(folder))
        except xml.XMLSyntaxError as error:
            return f"xml {number} {error.lineno}"
        version = root.get("ВерсияСхемы", "")
        if root.getroottree().docinfo.doctype or not re.fullmatch(r"[23]\.[0-9]{1,3}", version):
            return f"xml {number} 1"
        if version not in schemas:
            schemas[version] = load_schema(folder, version)
        try:
            schemas[version].assertValid(root)
        except xml.DocumentInvalid as error:
            return f"xml {number} {error.error_log[0].line}"
    return "ok" if number else "size"


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "extract-210":
        # The publisher embeds an escaped XSD in its public HTML documentation.
        page = Path(sys.argv[2]).read_text(encoding="utf-8")
        match = re.search(r"&lt;xsd:schema.*?&lt;/xsd:schema&gt;", page, re.S)
        if not match:
            raise ValueError("Schema missing")
        data = html.unescape(match.group()).encode("utf-8")
        folder = Path(sys.argv[3]).resolve(strict=True)
        schema = xml.fromstring(data, parser(folder))
        if schema.get("version") != "2.10" or schema.get("targetNamespace") != "urn:1C.ru:commerceml_2":
            raise ValueError("Unexpected schema")
        xml.XMLSchema(schema)
        with (folder / "2.10.xsd").open("xb") as output:
            output.write(data)
    else:
        try:
            print(validate(Path(sys.argv[1]).resolve(strict=True)))
        except (OSError, xml.LxmlError, ValueError, RuntimeError):
            print("schema")
