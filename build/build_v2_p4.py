"""Part 4: monthly Engine — recursive delinquency buckets, EMI, P&L, account state machine."""
import json
import pathlib as _pl
ROOT = _pl.Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
BUILD = ROOT / ".build"; BUILD.mkdir(exist_ok=True)
DIST = ROOT / "dist"; DIST.mkdir(exist_ok=True)
from openpyxl import load_workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter as gcl

JS = json.load(open(DATA / "js_reference.json"))
N = json.load(open(DATA / "named.json"))
G = json.load(open(DATA / "gcols.json"))
T = 36
AR = "Arial"
BLACK = Font(name=AR, size=10); BOLD = Font(name=AR, size=10, bold=True)
H2 = Font(name=AR, size=11, bold=True); GRAY = Font(name=AR, size=9, color="7F7F7F")
HDR = PatternFill("solid", fgColor="D9E1F2")
NUM = '#,##0;(#,##0);"-"'; PCT = '0.0%'

wb = load_workbook(BUILD / "wb2_part3.xlsx")
def w(ws, c, v, f=BLACK, fmt=None, fill=None, wrap=False):
    cell = ws[c]; cell.value = v; cell.font = f
    if fmt: cell.number_format = fmt
    if fill: cell.fill = fill
    if wrap: cell.alignment = Alignment(wrap_text=True, vertical="top")

en = wb.create_sheet("Engine")
# Column map (letters). Row 1 titles, data rows 2..37 (month 1..36).
C = {}
cols = [
 ("A","Month"),("B","OwnOrig"),("C","OpenOrig"),("D","TotOrig"),("E","Billed"),("F","BilledOm"),
 ("G","Active"),("H","ActiveOm"),("I","OpenSurv"),("J","ActShare"),("K","Stmt"),("L","LossP"),
 ("M","pdq"),("N","DQin"),
 ("O","DQ1"),("P","DQ2"),("Q","DQ3"),("R","DQ4"),("S","DQ5"),("T","DQ6"),("U","DQtot"),
 ("V","CO"),("W","Recov"),("X","CureF"),("Y","CureE"),("Z","PenPool"),("AA","PenColl"),
 ("AB","PlannedEMI"),("AC","EMIorig"),("AD","dBlend"),("AE","EMIorigNet"),("AF","EMIint"),("AG","EMIprin"),("AH","EMIdef"),("AI","EMIout"),
 ("AJ","FloatA"),("AK","Assets"),
 ("AL","RevFee"),("AM","RevConv"),("AN","RevIchg"),("AO","RevTot"),
 ("AP","GRT"),("AQ","CoF"),("AR","NCL"),("AS","Fraud"),
 ("AT","CAC"),("AU","Bureau"),("AV","KYC"),("AW","Svc"),("AX","Txn"),("AY","Coll"),("AZ","PayProc"),("BA","FixedOpex"),("BB","Opex"),
 ("BC","Pretax"),("BD","CIT"),("BE","NI"),("BF","CumNI"),("BG","CumOp"),
 ("BH","ECL"),("BI","Prov"),("BJ","NIstat"),("BK","CumStat"),
 ("BL","GoodAcct"),("BM","BLK1"),("BN","BLK2"),("BO","BLK3"),("BP","BLK4"),("BQ","BLK5"),("BR","BLK6"),
 ("BS","Blocked"),("BT","NetActive"),("BU","ChurnedCum"),("BV","ChargedOffCum"),("BW","CumGross"),
 ("BX","InflowAcct"),("BY","CuresAcct"),("BZ","EMIresAcct"),("CA","COAcct"),("CB","ChurnAcct"),
]
for letter, name in cols:
    C[name] = letter
    w(en, f"{letter}1", name, BOLD, fill=HDR)
    en.column_dimensions[letter].width = 11
en.column_dimensions["A"].width = 6

gb, ga, go, gl = G["billed"], G["active"], G["opensurv"], G["loss"]
gbo, gao = G["billedOm"], G["activeOm"]

for m in range(1, T + 1):
    r = 1 + m; pr = r - 1; i = m
    def ref(col): return f"{col}{r}"
    def pref(col): return f"{col}{pr}"
    e = lambda col, f: w(en, f"{col}{r}", f, BLACK, fmt=NUM)
    w(en, f"A{r}", m, fmt="0")
    # originations & grid pulls
    e("B", f"=Grid!{gcl(1+m)}{G['orig_own_row']}")
    e("C", f"=Grid!{gcl(1+m)}{G['orig_om_row']}")
    e("D", f"=B{r}+C{r}")
    e("E", f"=Grid!{gb}{11+m}")
    e("F", f"=Grid!{gbo}{11+m}")
    e("G", f"=Grid!{ga}{51+m}")
    e("H", f"=Grid!{gao}{51+m}")
    e("I", f"=Grid!{go}{91+m}")
    w(en, f"J{r}", f"=IF(I{r}=0,0,G{r}/I{r})", BLACK, fmt=PCT)
    e("L", f"=Grid!{gl}{131+m}")
    e("K", f"=E{r}*(1+{N['fee']})")
    w(en, f"M{r}", f"=IF(K{r}=0,0,N{r}/K{r})", BLACK, fmt='0.000%')
    # DQ inflow (peso): lossP*(1+fee)/((1-phiC-phiE)+phiE*dCu)
    e("N", f"=L{r}*(1+{N['fee']})/((1-{N['phiC']}-{N['phiE']})+{N['phiE']}*{N['dCu']})")
    # DQ buckets recursion
    e("O", f"=N{r}")
    for k, (cc, pc2) in enumerate([("P","O"),("Q","P"),("R","Q"),("S","R"),("T","S")]):
        e(cc, f"=IF(A{r}=1,0,{pc2}{pr}*(1-{N['hzC']}-{N['hzE']}))")
    e("U", f"=SUM(O{r}:T{r})")
    e("V", f"=IF(A{r}=1,0,T{pr}*(1-{N['hzC']}-{N['hzE']}))")
    e("W", f"=IF(A{r}<={N['recLag']},0,INDEX($V$2:$V$37,A{r}-{N['recLag']})*{N['rec']})")
    e("X", f"=IF(A{r}=1,0,U{pr}*{N['hzC']})")
    e("Y", f"=IF(A{r}=1,0,U{pr}*{N['hzE']})")
    # penalty pool
    e("Z", f"=IF(A{r}=1,0,Z{pr}*(1-{N['hzC']}-{N['hzE']}))+U{r}*{N['pen']}+N{r}*{N['pen']}*{N['retro']}")
    e("AA", f"=IF(A{r}=1,0,Z{pr}*{N['hzC']})")
    # EMI
    e("AB", f"=(K{r}-N{r})*{N['plannedEmi']}")
    e("AC", f"=(AB{r}+Y{r})*(1+{N['convFee']})")
    w(en, f"AD{r}", f"=IF(AB{r}+Y{r}=0,{N['dPl']},({N['dPl']}*AB{r}+{N['dCu']}*Y{r})/(AB{r}+Y{r}))", BLACK, fmt='0.000')
    e("AE", f"=AC{r}*(1-AD{r})")
    # EMI interest & principal: sum over k=1..6 of AEnet[t-k]*factor[k]
    ai = "+".join([f"IF(A{r}-{k}>=1,INDEX($AE$2:$AE$37,A{r}-{k})*Curves!$H${2+k},0)" for k in range(1, 7)])
    ap = "+".join([f"IF(A{r}-{k}>=1,INDEX($AE$2:$AE$37,A{r}-{k})*Curves!$I${2+k},0)" for k in range(1, 7)])
    e("AF", f"={ai}")
    e("AG", f"={ap}")
    e("AH", f"={N['t3']}*IF(A{r}-2>=1,INDEX($AC$2:$AC$37,A{r}-2)*INDEX($AD$2:$AD$37,A{r}-2),0)+{N['t6']}*IF(A{r}-3>=1,INDEX($AC$2:$AC$37,A{r}-3)*INDEX($AD$2:$AD$37,A{r}-3),0)")
    e("AI", f"=MAX(0,IF(A{r}=1,0,AI{pr})+AC{r}-AG{r}-AH{r})")
    # assets
    e("AJ", f"=K{r}*{N['floatm']}")
    e("AK", f"=AJ{r}+U{r}+AI{r}")
    # revenue
    e("AL", f"=(K{r}-N{r})/(1+{N['fee']})*{N['fee']}+X{r}/(1+{N['fee']})*{N['fee']}")
    e("AM", f"=(AB{r}+Y{r})*{N['convFee']}")
    e("AN", f"=E{r}*{N['ichg']}")
    e("AO", f"=AL{r}+AM{r}+AN{r}+AF{r}+AA{r}")
    # costs
    e("AP", f"=AO{r}*{N['grt']}")
    e("AQ", f"=AK{r}*{N['buf']}*{N['cof']}/12")
    e("AR", f"=V{r}-W{r}+AH{r}")
    e("AS", f"=(E{r}-F{r})*{N['fraudOwn']}+F{r}*{N['fraudOm']}")
    e("AT", f"=B{r}*Funnel!$B$9+C{r}*Funnel!$C$9")
    e("AU", f"=B{r}*Funnel!$B$8*{N['bureau']}+C{r}*Funnel!$C$8*{N['bureau']}")
    e("AV", f"=D{r}*{N['kyc']}")
    e("AW", f"=G{r}*{N['svc']}")
    e("AX", f"=G{r}*{N['txnPer']}*{N['txnCost']}")
    e("AY", f"=U{r}*{N['collRate']}")
    e("AZ", f"=H{r}*{N['instapay']}")
    e("BA", f"={N['fxStart']}+({N['fxEnd']}-{N['fxStart']})*MIN((A{r}-1)/{N['fxRamp']},1)")
    e("BB", f"=AT{r}+AU{r}+AV{r}+AW{r}+AX{r}+AY{r}+AZ{r}+BA{r}")
    e("BC", f"=AO{r}-AP{r}-AQ{r}-AR{r}-AS{r}-BB{r}")
    e("BD", f"=MAX(BC{r},0)*{N['cit']}")
    e("BE", f"=BC{r}-BD{r}")
    e("BF", f"=IF(A{r}=1,BE{r},BF{pr}+BE{r})")
    e("BG", f"=IF(A{r}=1,BC{r},BG{pr}+BC{r})")
    # statutory
    e("BH", f"=O{r}*{N['ecl1']}+P{r}*{N['ecl2']}+Q{r}*{N['ecl3']}+R{r}*{N['ecl4']}+S{r}*{N['ecl5']}+T{r}*{N['ecl6']}+AI{r}*{N['eclEmi']}+AJ{r}*{N['eclFloat']}")
    e("BI", f"=AR{r}+BH{r}-IF(A{r}=1,0,BH{pr})")
    e("BJ", f"=(AO{r}-AP{r}-AQ{r}-BI{r}-AS{r}-BB{r})-MAX(AO{r}-AP{r}-AQ{r}-BI{r}-AS{r}-BB{r},0)*{N['cit']}")
    e("BK", f"=IF(A{r}=1,BJ{r},BK{pr}+BJ{r})")
    # ----- account state machine -----
    # inflow uses PRIOR good-standing * actShare(this month) * pdq
    e("BX", f"=IF(A{r}=1,0,BL{pr})*J{r}*M{r}")
    e("BY", f"=IF(A{r}=1,0,(BM{pr}+BN{pr}+BO{pr}+BP{pr}+BQ{pr}+BR{pr})*{N['hzC']})")
    e("BZ", f"=IF(A{r}=1,0,(BM{pr}+BN{pr}+BO{pr}+BP{pr}+BQ{pr}+BR{pr})*{N['hzE']})")
    e("CA", f"=IF(A{r}=1,0,BR{pr}*(1-{N['hzC']}-{N['hzE']}))")
    e("CB", f"=IF(A{r}<={N['churnStart']},0,IF(A{r}=1,0,BL{pr})*{N['churn']})")
    # blocked buckets: BM=inflow, BN..BR age prior buckets
    e("BM", f"=BX{r}")
    for cc, pc2 in [("BN","BM"),("BO","BN"),("BP","BO"),("BQ","BP"),("BR","BQ")]:
        e(cc, f"=IF(A{r}=1,0,{pc2}{pr}*(1-{N['hzC']}-{N['hzE']}))")
    e("BS", f"=SUM(BM{r}:BR{r})")
    e("BL", f"=MAX(0,IF(A{r}=1,0,BL{pr})+D{r}-CB{r}-BX{r}+BY{r}+BZ{r})")
    e("BT", f"=BL{r}*J{r}")
    e("BU", f"=IF(A{r}=1,CB{r},BU{pr}+CB{r})")
    e("BV", f"=IF(A{r}=1,CA{r},BV{pr}+CA{r})")
    e("BW", f"=IF(A{r}=1,D{r},BW{pr}+D{r})")

wb.save(BUILD / "wb2_part4.xlsx")
print("part4 saved (Engine) — columns:", len(cols))
