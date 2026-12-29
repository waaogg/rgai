"""Make the offline text reader using pypdf 6.21.4 (BSD-3-Clause).
Use Python >=3.9 and install the pinned pypdf distribution only when rebuilding.
The unmodified package and MIT/BSD notices stay private to the server.
"""
from pathlib import Path
from importlib import metadata
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
d=metadata.distribution("pypdf")
assert d.version=="6.21.4"
out=Path(__file__).resolve().parents[1]/"rollout/inbox/pdf-reader.zip"
members={str(x).replace("\\","/"):d.locate_file(x) for x in d.files if str(x).replace("\\","/").startswith("pypdf/") and x.suffix==".py"}
members["LICENSE"]=next(d.locate_file(x) for x in d.files if x.name=="LICENSE" and ".dist-info" in str(x))
members["METADATA"]=next(d.locate_file(x) for x in d.files if x.name=="METADATA")
assert len(members)>30 and 'pypdf/__init__.py' in members
with ZipFile(out,'w',ZIP_DEFLATED) as z:
 for name,p in sorted(members.items()):
  if not p.is_file():raise ValueError(name)
  z.writestr(ZipInfo(name),p.read_bytes(),compress_type=ZIP_DEFLATED)
print(len(members),out.stat().st_size)
