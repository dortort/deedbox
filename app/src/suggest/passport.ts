/** ISO 3166-1: the three letters of a passport and the two that a record keeps. */
const CODES = new Map(
  (
    'ABWAW AFGAF AGOAO AIAAI ALAAX ALBAL ANDAD AREAE ARGAR ARMAM ASMAS ATAAQ ATFTF ATGAG AUSAU ' +
    'AUTAT AZEAZ BDIBI BELBE BENBJ BESBQ BFABF BGDBD BGRBG BHRBH BHSBS BIHBA BLMBL BLRBY BLZBZ ' +
    'BMUBM BOLBO BRABR BRBBB BRNBN BTNBT BVTBV BWABW CAFCF CANCA CCKCC CHECH CHLCL CHNCN CIVCI ' +
    'CMRCM CODCD COGCG COKCK COLCO COMKM CPVCV CRICR CUBCU CUWCW CXRCX CYMKY CYPCY CZECZ DEUDE ' +
    'DJIDJ DMADM DNKDK DOMDO DZADZ ECUEC EGYEG ERIER ESHEH ESPES ESTEE ETHET FINFI FJIFJ FLKFK ' +
    'FRAFR FROFO FSMFM GABGA GBRGB GEOGE GGYGG GHAGH GIBGI GINGN GLPGP GMBGM GNBGW GNQGQ GRCGR ' +
    'GRDGD GRLGL GTMGT GUFGF GUMGU GUYGY HKGHK HMDHM HNDHN HRVHR HTIHT HUNHU IDNID IMNIM INDIN ' +
    'IOTIO IRLIE IRNIR IRQIQ ISLIS ISRIL ITAIT JAMJM JEYJE JORJO JPNJP KAZKZ KENKE KGZKG KHMKH ' +
    'KIRKI KNAKN KORKR KWTKW LAOLA LBNLB LBRLR LBYLY LCALC LIELI LKALK LSOLS LTULT LUXLU LVALV ' +
    'MACMO MAFMF MARMA MCOMC MDAMD MDGMG MDVMV MEXMX MHLMH MKDMK MLIML MLTMT MMRMM MNEME MNGMN ' +
    'MNPMP MOZMZ MRTMR MSRMS MTQMQ MUSMU MWIMW MYSMY MYTYT NAMNA NCLNC NERNE NFKNF NGANG NICNI ' +
    'NIUNU NLDNL NORNO NPLNP NRUNR NZLNZ OMNOM PAKPK PANPA PCNPN PERPE PHLPH PLWPW PNGPG POLPL ' +
    'PRIPR PRKKP PRTPT PRYPY PSEPS PYFPF QATQA REURE ROURO RUSRU RWARW SAUSA SDNSD SENSN SGPSG ' +
    'SGSGS SHNSH SJMSJ SLBSB SLESL SLVSV SMRSM SOMSO SPMPM SRBRS SSDSS STPST SURSR SVKSK SVNSI ' +
    'SWESE SWZSZ SXMSX SYCSC SYRSY TCATC TCDTD TGOTG THATH TJKTJ TKLTK TKMTM TLSTL TONTO TTOTT ' +
    'TUNTN TURTR TUVTV TWNTW TZATZ UGAUG UKRUA UMIUM URYUY USAUS UZBUZ VATVA VCTVC VENVE VGBVG ' +
    'VIRVI VNMVN VUTVU WLFWF WSMWS YEMYE ZAFZA ZMBZM ZWEZW'
  )
    .split(' ')
    .map((pair) => [pair.slice(0, 3), pair.slice(3)]),
);

/** Germany prints one letter, and British passports tell kinds of nationals apart. */
const country = (code: string) =>
  ({ 'D<<': 'DE', GBD: 'GB', GBN: 'GB', GBO: 'GB', GBS: 'GB', RKS: 'XK' })[code] ??
  CODES.get(code) ??
  null;

function date(digits: string, century: (year: number) => number): string | null {
  const [, year = '', month, day] = /^(\d\d)(\d\d)(\d\d)$/.exec(digits) ?? [];
  return year && `${century(Number(year)) + Number(year)}-${month}-${day}`;
}

const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();

const nameOf = (part = '') => part.split('<').filter(Boolean).map(titleCase).join(' ');

/** The details in the two lines of a passport, by the field of a person that takes them. */
export function passportFields(lines: string, now: number): Record<string, string | null> {
  const [first = '', second = ''] = lines.split('\n');
  const [surname, given] = first.slice(5).split('<<');
  const thisYear = new Date(now).getUTCFullYear() % 100;
  return {
    legalName: [nameOf(given), nameOf(surname)].filter(Boolean).join(' '),
    birthDate: date(second.slice(13, 19), (year) => (year > thisYear ? 1900 : 2000)),
    nationality: country(second.slice(10, 13)),
    passportNumber: second.slice(0, 9).replaceAll('<', ''),
    passportCountry: country(first.slice(2, 5)),
    passportExpires: date(second.slice(21, 27), () => 2000),
  };
}
