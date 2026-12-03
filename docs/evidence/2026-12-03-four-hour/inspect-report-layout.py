"""Verify the rendered Chinese report carries real CJK text and page-local layout."""
import argparse,hashlib,json,re
from pathlib import Path
from PIL import Image
from pypdf import PdfReader
import pdfplumber
p=argparse.ArgumentParser();p.add_argument("--pdf",type=Path,required=True);p.add_argument("--docx",type=Path,required=True)
p.add_argument("--output",type=Path,required=True);p.add_argument("--final",action="store_true");a=p.parse_args()
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
reader=PdfReader(a.pdf);pages=[];text=[]
with pdfplumber.open(a.pdf) as doc:
    assert len(doc.pages)==len(reader.pages)==12
    for i,page in enumerate(doc.pages,1):
        page_text=reader.pages[i-1].extract_text();text.append(page_text)
        chars=[x for x in page.chars if str(x.get("text","")).strip()]
        cjk=[x for x in chars if re.search(r"[\u3400-\u9fff]",x["text"])]
        assert len(cjk)>100,("Chinese page text missing",i)
        bbox=[min(c["x0"] for c in chars),min(c["top"] for c in chars),max(c["x1"] for c in chars),max(c["bottom"] for c in chars)]
        assert bbox[0]>12 and bbox[1]>4 and bbox[2]<page.width-12 and bbox[3]<page.height-4,(i,bbox)
        png=a.pdf.parent/("page-"+str(i)+".png");im=Image.open(png)
        assert im.size==(1414,2000)
        pages.append({"page":i,"cjkGlyphs":len(cjk),"fonts":sorted(set(c["fontname"] for c in cjk)),"textBoundsPoints":[round(x,2) for x in bbox],"pagePngSha256":sha(png)})
full=re.sub(r"\s+","","".join(text))
assert all(s in full for s in ["四小时","供应商","12/12","19/25","真实","下一步"])
if a.final:
    assert all(s in full for s in ["392/392","640","8.23.0"]) and "待归档" not in full and "进行中待归档" not in full
result={"pdfSha256":sha(a.pdf),"docxSha256":sha(a.docx),"pageCount":len(pages),"pages":pages,
"scope":"Text extraction, embedded CJK glyphs, page boundaries and raster dimensions. Separate visual review covers tables and layout."}
a.output.write_text(json.dumps(result,indent=2)+"\n")
print("Verified",len(pages),"nonblank rendered pages and",sum(x["cjkGlyphs"] for x in pages),"CJK glyphs.")
