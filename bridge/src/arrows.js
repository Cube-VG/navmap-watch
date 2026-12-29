// Made by tools/make-arrows.mjs; change the shapes there.

// Sent by a watch that has these shapes built in. Add one to it (and to NavLink's ARROW_SET) when they change: an older
// watch then gets them with the trip again.
export const ARROW_SET = 1;

export const ARROWS = {
  ARRIVE: "C?@@S[@@Q]@@O_@@N`@@MaA@Lb@@Kc@AKUYcAAJS[dCAJR\\dAAJS[d@AKUYc@@KcA@Lb@@Ma@@N`A@O_A@P^B@Q]A@R\\A@S[A@TZA@UYA@VXC?",
  FERRY: "M?K@N`A?@@Fh@@Gg@@Hf@@Ie@@Jd@@Kc@@Lb@@Ma@@N`@@O_B?C@EiB?",
  FORK_LEFT: "C?@@EF@@DJ@@DO@@DT@ADWac@ADV`d@ADT`d@ACS_c@ACQ_b@ACP^b@ACQ^a@ACQ]a@ACR]`@ACS\\`@BBIJS\\_@BBGJT[_@BBFKU[^@BBDLUZ^@BBCLVZ]@AMWY]@ANWY\\@@N\\@@O[@@P[@@PZ@@Q[A@R[N@S[@@TZ",
  FORK_RIGHT: "C?@@hi@@dj@@_j@@Zj@AKMWj@AJNXj@AJNZj@AKO[k@ALO]k@ALP^k@AMP]k@AMQ]k@ANQ\\k@ANR[k@BOR[del@BOSZdgl@BPSYchl@BPTYbjl@BQTXbkl@AQUWa@ARUW`@@R`@@S_@@S^@@T^@@S]A@S\\N@S[@@TZ",
  MERGE: "C?@@VX@@UY@@TZ@@S[@@R\\@@Q]@@P^@@O_@@N`@@Ma@@Lb@@Kc@@JdK@S[@@R[A@Q[@@P[@@O\\@@N]@AMXY]@AMWZ^@ALV[_@AKU\\`@AJU]a@AIT]a@AIS^b@AHR_c@AGQ`d@AGQae@AGPae@AGObd@@HN",
  RAMP_LEFT: "B?@@`bC@_c@AGZ_c@AGY_c@AGX_c@AGW_c@AGV_c@AGU_cAAGT_c@AGU_c@AGV_c@AGW_c@AGX_c@AGY_c@BGMOZ_c@BGLP[_c@BGKQ\\_c@BGJR]_c@BGIS^_c@AGHTc@@Uc@@Vc@@Wc@@Xc@@Yd@@Ze@@[e@@\\eK@]e@@^d",
  RAMP_RIGHT: "B?@@LNC@KO@AKOTg@AKOUg@AKOVg@AKOWg@AKOXg@AKOYgAAKOZg@AKOYg@AKOXg@AKOWg@AKOVg@AKOUg@BKOT_ag@BKOS^bg@BKOR]cg@BKOQ\\dg@BKOP[eg@AKZfg@@KY@@KX@@KW@@KV@@JU@@IT@@IS@@IRK@IQ@@JP",
  ROUNDABOUT_LEFT: "J?@ALMZ\\@AKMV`@AJMTb@AIMSc@BHMRW_d@BGMQUae@BFMPTbf@BEMPScf@BDMOScg@ACRdg@ABSdg@AATdgAA@Tdh@AATdg@ABTdg@ACUdg@ADVcg@AEWcf@AFXbf@BGMN]ae@BHMO^_d@AIMOc@AJMPb@AKMQ`@ALMS_@@T_I@W_",
  ROUNDABOUT_RIGHT: "J?@ARTab@ANXac@ALZad@AK[ae@BJOW\\af@BIMY]ag@BHLZ^ah@BHK[^ai@BGK[_aj@AGJ\\k@AGJ[l@AGJZmAAFJZn@AGJZm@AGJZl@AGJYk@AGKXj@AHKWi@AHLVh@BIMQ`ag@BJOP_af@AK_ae@AL^ad@AN]ac@AO[ab@@OZI@OW",
  SHARP_LEFT: "G?@@_c@@^d@@]e@@\\e@@[e@@Ze@@Ye@@Xe@@We@@Ve@@Ue@AGHTe@AGISe@AGJRe@BGKQ\\]e@BGLP[]e@BGMOZ]e@AGY]e@AGX]e@AGW]e@AGV]e@AGU]eAAGT]e@AGU]e@AGV]e@AGW]e@AGX]e@AGY]e@AGZ]eH@]e@@^d",
  SHARP_RIGHT: "G?@@KO@@JP@@IQ@@IR@@IS@@IT@@IU@@IV@@IW@@IX@@IY@AIZfg@AI[eg@AI\\dg@BIQR]cg@BIQS^bg@BIQT_ag@AIQUg@AIQVg@AIQWg@AIQXg@AIQYgAAIQZg@AIQYg@AIQXg@AIQWg@AIQVg@AIQUg@AIQTgH@IQ@@JP",
  SLIGHT_LEFT: "E?@@GZ@@GY@@GX@@GW@@GV@@GUA@GT@@GU@@GV@@GW@@GX@@GY@AGMOZ@AGLP[@AGKQ\\@AGJR]@AGIS^@AGHT_@@U`@@Va@@Wb@@Xb@@YbP@Zb@@[a",
  SLIGHT_RIGHT: "E?@@Tg@@Ug@@Vg@@Wg@@Xg@@YgA@Zg@@Yg@@Xg@@Wg@@Vg@@Ug@AT_ag@AS^bg@AR]cg@AQ\\dg@AP[eg@AOZfg@@NY@@MX@@LW@@LV@@LUP@LT@@MS",
  STRAIGHT: "C?@@VX@@UY@@TZ@@S[@@R\\@@Q]@@P^@@O_@@N`@@Ma@@Lb@@Kc@@Jd]@S[@@TZ",
  TURN_LEFT: "H?@@OP@@NP@@MP@@LP@@KP@@JP@@IP@@HP@@GP@@Fc@@Ed@@DeA@Ce@@De@@Ee@@Fe@AGP]e@AHP]e@AIP]e@AJP]e@AKP]e@ALP]e@AMP]e@ANP]e@AOP]eK@]e@@^d",
  TURN_RIGHT: "H?@@^_@@^`@@^a@@^b@@^c@@^d@@^e@@^f@@^g@@Kh@@Ji@@IjA@Ik@@Ij@@Ii@@Ih@AIQ^g@AIQ^f@AIQ^e@AIQ^d@AIQ^c@AIQ^b@AIQ^a@AIQ^`@AIQ^_K@IQ@@JP",
  UTURN_LEFT: "B?@@U]@@S_@@Qa@@Pb@@Oc@@NdA@Me@ALW[f@ALU]fAAKT^gNAKS_g@AB\\_g@AC[_g@ADZ_g@AEY_g@AFX_g@AGW_g@AHV_g@AIU_g@AJT_g@AKS_g@ALR_g@AMQ_g@ANP_gC@_g@@`f",
  UTURN_RIGHT: "B?@@QY@@O[@@M]@@L^@@K_@@J`A@Ia@AHSWb@AHQYbAAGPZcNAGO[c@AGORl@AGOSk@AGOTj@AGOUi@AGOVh@AGOWg@AGOXf@AGOYe@AGOZd@AGO[c@AGO\\b@AGO]a@AGO^`C@GO@@HN",
};

/** The arrow for one of Google's maneuvers. */
export function arrowFor(maneuver) {
  const name = maneuver.replace(/^TURN_(SLIGHT|SHARP)_/, "$1_").replace("FERRY_TRAIN", "FERRY");
  return name in ARROWS ? name : "STRAIGHT";
}
