# Builds realistic .xlsx test files with openpyxl (shared strings, styles, real date cells), independent of our own writer.
import datetime, openpyxl
from openpyxl.styles import Font
H = ["Student ID","Full Name","Class","Section","Roll No","Father's Name","Mother's Name","Date of Birth","Address","Contact","Status"]
def book(path, header, rows, sheet="Students", extra_sheet=True):
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = sheet
    if extra_sheet:
        i = wb.create_sheet("Notes"); i["A1"] = "ignore me"
    ws.append(header)
    for c in ws[1]: c.font = Font(bold=True)
    for r in rows: ws.append(r)
    wb.save(path)
d = datetime.datetime
book("fixtures/good.xlsx", H + ["House"], [
  ["0002", "Anita Das", "5", "A", 1, "Raj Das", "Mita Das", d(2015,3,14), "12 Lake Rd", "9876543210", "ACTIVE", "Red"],
  [1001, "Bimal Roy", "Class 5", "a", "2", "Hari Roy", "Gita Roy", "2015-07-01", None, None, None, "blue"],
  ["S-3", "Chandra Sen & Sons", "6", "A", 1, "A Sen", "B Sen", "21/09/2014", "Flat <2>", None, None, None],
  ["S-4", "Debashis Pal", 7, "A", 12, "K Pal", "L Pal", d(2013,1,5), None, None, "ARCHIVED", None]])
bad = [
  ["S100","Valid Student","5","A",1,"F","M","2015-01-01",None,None,None],
  ["S100","Dup Id","5","A",2,"F","M","2015-01-01",None,None,None],
  ["S101","Bad Class","12","A",3,"F","M","2015-01-01",None,None,None],
  ["S102","Bad Section","5","Z",4,"F","M","2015-01-01",None,None,None],
  ["S103","Future Born","5","A",5,"F","M","2090-01-01",None,None,None],
  ["S104","","5","A",6,"F","M","2015-01-01",None,None,None],
  ["S105","Formula Cell","5","A",7,"F","M","2015-01-01","=HYPERLINK(\"http://evil\",\"x\")",None,None],
  ["S106","Roll Clash","5","A",1,"F","M","2015-01-01",None,None,None],
  ["S107","Roll Text","5","A","abc","F","M","2015-01-01",None,None,None],
  ["S 108","Space Id","5","A",8,"F","M","2015-01-01",None,None,None]]
book("fixtures/bad.xlsx", H, bad)
book("fixtures/badheader.xlsx", ["Student ID","Full Name","Class","Section","Roll No","Mystery Column"], [["X1","N","5","A",1,"?"]])
book("fixtures/empty.xlsx", H, [])
rows = [[f"B{c}{i:04d}", f"Student {c}-{i}", str(c), "A", i, "Father", "Mother", d(2012+ (c-5)*-1+3, (i%12)+1, (i%27)+1)] for c in range(5,10) for i in range(1,241)]
book("fixtures/big.xlsx", H[:8], rows)
open("fixtures/notxlsx.xlsx","wb").write(b"this is not a zip file at all"*10)
print("fixtures ok")
