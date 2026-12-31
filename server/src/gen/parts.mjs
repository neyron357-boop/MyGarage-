// Made by app/scripts/owner-server.cjs from app/src/domain/parts/server.ts (`npm run owner:server`). Not edited by hand.

// src/domain/partNumbers.ts
var pnKey = (s) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
function placeholderPn(key2) {
  if (key2.length < 3) return true;
  if (/^(.)\1+$/.test(key2)) return true;
  return ["123", "1234", "12345", "123456", "1234567", "12345678", "NA", "NIL", "NONE", "NOCODE"].includes(key2);
}
function pnKeys(s) {
  const raw = (s ?? "").trim();
  if (!raw) return [];
  const out = /* @__PURE__ */ new Set();
  const whole = pnKey(raw);
  if (!placeholderPn(whole)) out.add(whole);
  for (const piece of raw.split(/[/,;|()]+/)) {
    const k = pnKey(piece);
    if (k && !placeholderPn(k)) out.add(k);
  }
  return [...out];
}
function looksLikePn(q) {
  const t = q.trim();
  if (!t || /\s{2,}/.test(t)) return false;
  if (t.split(/\s+/).length > 3) return false;
  const k = pnKey(t);
  if (k.length < 5 || !/\d/.test(k)) return false;
  if (/^(19|20)\d{2}$/.test(k)) return false;
  if (/^\d{3}\/\d{2}/.test(t)) return false;
  if (/^(00971|971|0)5\d{8}$/.test(k)) return false;
  return t.split(/\s+/).every((w) => /\d/.test(w) || w.length <= 4);
}

// src/domain/carCatalog.ts
var CAR_CATALOG = {
  Toyota: [
    "Land Cruiser",
    "Land Cruiser Prado",
    "Land Cruiser 70",
    "Camry",
    "Corolla",
    "Corolla Cross",
    "Yaris",
    "Yaris Cross",
    "RAV4",
    "Fortuner",
    "Hilux",
    "Hiace",
    "Coaster",
    "Avalon",
    "Rush",
    "Raize",
    "Innova",
    "Sequoia",
    "Tundra",
    "Tacoma",
    "4Runner",
    "FJ Cruiser",
    "Highlander",
    "Granvia",
    "C-HR",
    "Crown",
    "Supra",
    "GR86",
    "86",
    "Previa",
    "Sienna",
    "Avanza",
    "Veloz",
    "Urban Cruiser",
    "bZ4X",
    "Echo"
  ],
  Nissan: [
    "Patrol",
    "Patrol Safari",
    "Patrol Pickup",
    "Sunny",
    "Altima",
    "Maxima",
    "Sentra",
    "Kicks",
    "X-Trail",
    "Pathfinder",
    "Armada",
    "Navara",
    "Juke",
    "Qashqai",
    "Magnite",
    "Tiida",
    "Micra",
    "Murano",
    "Xterra",
    "Urvan",
    "370Z",
    "Z",
    "GT-R"
  ],
  Lexus: [
    "LX",
    "LX 570",
    "LX 600",
    "GX",
    "GX 460",
    "GX 550",
    "RX",
    "RX 350",
    "RX 500h",
    "NX",
    "NX 350",
    "UX",
    "ES",
    "ES 250",
    "ES 350",
    "IS",
    "IS 300",
    "LS",
    "LS 500",
    "GS",
    "RC",
    "LC",
    "LM",
    "TX",
    "LBX"
  ],
  Mitsubishi: ["Pajero", "Pajero Sport", "Montero", "L200", "Triton", "Lancer", "Lancer EX", "Attrage", "Mirage", "ASX", "Outlander", "Eclipse Cross", "Xpander", "Galant", "Canter"],
  Hyundai: [
    "Accent",
    "Elantra",
    "Sonata",
    "Azera",
    "Grandeur",
    "Tucson",
    "Santa Fe",
    "Creta",
    "Kona",
    "Venue",
    "Palisade",
    "i10",
    "Grand i10",
    "i20",
    "i30",
    "Veloster",
    "H-1",
    "Staria",
    "Ioniq 5",
    "Ioniq 6"
  ],
  Kia: [
    "Picanto",
    "Pegas",
    "Rio",
    "Cerato",
    "K5",
    "Optima",
    "Cadenza",
    "K8",
    "Soul",
    "Seltos",
    "Sonet",
    "Sportage",
    "Sorento",
    "Telluride",
    "Carnival",
    "Carens",
    "Mohave",
    "EV6",
    "EV9"
  ],
  Honda: ["Civic", "Accord", "City", "Jazz", "HR-V", "CR-V", "ZR-V", "Pilot", "Passport", "Odyssey"],
  Mazda: ["Mazda2", "Mazda3", "Mazda6", "CX-3", "CX-30", "CX-5", "CX-60", "CX-9", "CX-90", "MX-5", "BT-50"],
  Ford: [
    "F-150",
    "F-150 Raptor",
    "F-250",
    "Ranger",
    "Ranger Raptor",
    "Explorer",
    "Expedition",
    "Edge",
    "Escape",
    "Territory",
    "Everest",
    "Bronco",
    "Mustang",
    "Taurus",
    "Fusion",
    "Focus",
    "Fiesta",
    "Figo",
    "EcoSport",
    "Transit"
  ],
  Chevrolet: [
    "Tahoe",
    "Suburban",
    "Silverado",
    "Colorado",
    "Traverse",
    "Blazer",
    "Equinox",
    "Captiva",
    "Trailblazer",
    "Groove",
    "Spark",
    "Aveo",
    "Cruze",
    "Malibu",
    "Impala",
    "Caprice",
    "Lumina",
    "Camaro",
    "Corvette",
    "Express"
  ],
  GMC: ["Yukon", "Yukon XL", "Sierra", "Canyon", "Acadia", "Terrain", "Savana", "Hummer EV"],
  Cadillac: ["Escalade", "XT4", "XT5", "XT6", "CT4", "CT5", "CTS", "ATS", "SRX", "Lyriq"],
  Dodge: ["Charger", "Challenger", "Durango", "Journey", "Caliber", "Neon", "Ram"],
  RAM: ["1500", "1500 TRX", "2500", "3500"],
  Jeep: ["Wrangler", "Grand Cherokee", "Grand Cherokee L", "Cherokee", "Compass", "Renegade", "Gladiator", "Wagoneer", "Grand Wagoneer"],
  Chrysler: ["300", "300C", "Pacifica"],
  Lincoln: ["Navigator", "Aviator", "Nautilus", "Corsair", "MKZ", "MKX"],
  Hummer: ["H1", "H2", "H3"],
  "Mercedes-Benz": [
    "A-Class",
    "C-Class",
    "E-Class",
    "S-Class",
    "CLA",
    "CLS",
    "GLA",
    "GLB",
    "GLC",
    "GLE",
    "GLS",
    "G-Class",
    "G 63 AMG",
    "AMG GT",
    "SL",
    "V-Class",
    "Vito",
    "Sprinter",
    "Maybach S-Class",
    "EQE",
    "EQS"
  ],
  BMW: [
    "1 Series",
    "2 Series",
    "3 Series",
    "4 Series",
    "5 Series",
    "7 Series",
    "8 Series",
    "X1",
    "X2",
    "X3",
    "X4",
    "X5",
    "X6",
    "X7",
    "XM",
    "Z4",
    "M3",
    "M4",
    "M5",
    "i4",
    "i7",
    "iX"
  ],
  Audi: ["A3", "A4", "A5", "A6", "A7", "A8", "Q2", "Q3", "Q5", "Q7", "Q8", "RS6", "RS Q8", "TT", "R8", "e-tron", "e-tron GT"],
  Volkswagen: ["Golf", "Golf GTI", "Jetta", "Passat", "Polo", "Tiguan", "Touareg", "Teramont", "T-Roc", "Arteon", "Amarok", "Transporter", "Beetle", "ID.4"],
  Porsche: ["Cayenne", "Cayenne Coupe", "Macan", "Panamera", "911", "Taycan", "Cayman", "Boxster", "718"],
  "Land Rover": ["Range Rover", "Range Rover Sport", "Range Rover Velar", "Range Rover Evoque", "Defender", "Discovery", "Discovery Sport", "LR4"],
  Jaguar: ["F-Pace", "E-Pace", "I-Pace", "XF", "XE", "XJ", "F-Type"],
  Mini: ["Cooper", "Cooper S", "Countryman", "Clubman", "Paceman"],
  Volvo: ["XC40", "XC60", "XC90", "S60", "S90", "V60", "EX30"],
  Peugeot: ["208", "301", "308", "408", "508", "2008", "3008", "5008", "Partner", "Expert", "Boxer", "Landtrek"],
  Renault: ["Duster", "Symbol", "Logan", "Megane", "Koleos", "Captur", "Talisman", "Kwid", "Dokker", "Master"],
  Citroen: ["C3", "C4", "C5", "C5 Aircross", "Berlingo", "Jumpy"],
  Infiniti: ["QX80", "QX60", "QX56", "QX55", "QX50", "QX70", "FX35", "Q50", "Q60", "Q70"],
  Acura: ["MDX", "RDX", "TLX", "ZDX"],
  Suzuki: ["Swift", "Dzire", "Ciaz", "Baleno", "Ertiga", "Vitara", "Grand Vitara", "Jimny", "Fronx", "Celerio", "Alto", "S-Presso", "APV"],
  Subaru: ["Forester", "Outback", "XV", "Crosstrek", "Impreza", "Legacy", "WRX", "BRZ", "Ascent"],
  Isuzu: ["D-Max", "MU-X", "NPR", "NQR", "ELF"],
  MG: ["MG3", "MG4", "MG5", "MG6", "MG7", "ZS", "ZS EV", "HS", "RX5", "RX8", "GT", "One", "Whale"],
  Geely: ["Coolray", "Emgrand", "Tugella", "Monjaro", "Okavango", "Azkarra", "Starray", "Preface", "Geometry C"],
  Chery: ["Tiggo 2", "Tiggo 4", "Tiggo 4 Pro", "Tiggo 7", "Tiggo 7 Pro", "Tiggo 8", "Tiggo 8 Pro", "Arrizo 5", "Arrizo 6", "Arrizo 8"],
  Omoda: ["C5", "E5"],
  Jaecoo: ["J7", "J8"],
  Haval: ["H6", "H6 GT", "Jolion", "Dargo", "H9", "H2"],
  GWM: ["Wingle", "Poer", "Cannon"],
  Tank: ["300", "500"],
  Changan: ["Alsvin", "Eado", "CS35", "CS35 Plus", "CS55", "CS75", "CS85", "CS95", "UNI-K", "UNI-T", "UNI-V", "Hunter"],
  JAC: ["J7", "JS3", "JS4", "JS6", "S3", "T8"],
  Jetour: ["X70", "X70 Plus", "X90", "Dashing", "T1", "T2"],
  Exeed: ["LX", "TXL", "VX", "RX"],
  Hongqi: ["H5", "H9", "HS5", "HS7", "E-HS9"],
  GAC: ["GS3", "GS4", "GS8", "GA4", "GA6", "GA8", "Emkoo", "Empow", "M8"],
  BAIC: ["X35", "X55", "X7", "BJ40", "BJ60"],
  Bestune: ["T77", "T99", "B70"],
  BYD: ["Atto 3", "Seal", "Han", "Tang", "Song Plus", "Dolphin", "Qin Plus", "Shark"],
  Zeekr: ["001", "007", "X"],
  "Lynk & Co": ["01", "03", "05", "09"],
  Tesla: ["Model 3", "Model Y", "Model S", "Model X", "Cybertruck"],
  Polestar: ["2", "3", "4"],
  Genesis: ["G70", "G80", "G90", "GV60", "GV70", "GV80"],
  Bentley: ["Bentayga", "Continental GT", "Flying Spur", "Mulsanne"],
  "Rolls-Royce": ["Cullinan", "Ghost", "Phantom", "Wraith", "Dawn", "Spectre"],
  Lamborghini: ["Urus", "Huracan", "Aventador", "Revuelto"],
  Ferrari: ["Roma", "Portofino", "Purosangue", "296 GTB", "F8 Tributo", "SF90", "812", "488"],
  Maserati: ["Levante", "Ghibli", "Quattroporte", "Grecale", "MC20"],
  "Aston Martin": ["DBX", "DB11", "DB12", "Vantage", "DBS"],
  McLaren: ["720S", "750S", "Artura", "GT", "570S"],
  "Alfa Romeo": ["Giulia", "Stelvio", "Tonale"],
  Fiat: ["500", "Tipo", "Doblo", "Fiorino", "Ducato"],
  Opel: ["Corsa", "Astra", "Insignia", "Mokka", "Crossland", "Grandland"],
  Skoda: ["Octavia", "Superb", "Kodiaq", "Karoq", "Kamiq", "Rapid", "Fabia"],
  Fuso: ["Canter", "Rosa"],
  Hino: ["300", "500"],
  "Ashok Leyland": ["Falcon", "Oyster", "Partner", "Dost", "AVTR"]
};
var CAR_MAKES = Object.keys(CAR_CATALOG).sort((a, b) => a.localeCompare(b, "en"));

// src/domain/items.ts
function lineName(name, kind) {
  return kind === "discount" ? name : name.toLocaleUpperCase("en");
}

// src/domain/lineDetail.ts
var WARRANTY = new RegExp("(?<![\\p{L}\\p{N}])(?:(?:WITH\\s+)?(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)\\s*(?:OF\\s+)?(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)|(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\\p{L}*)\\s*:?\\s*(\\d{1,2})\\s*(MONTHS?|MON|MTHS?|M|МЕС\\p{L}*|DAYS?|ДН\\p{L}*|ДЕН\\p{L}*|YEARS?|YRS?|ГОД\\p{L}*|ЛЕТ)|NO\\s+(?:WARRANTY|GUARANTEE)|БЕЗ\\s+ГАРАНТИИ)(?![\\p{L}\\p{N}])", "iu");

// src/domain/ai.ts
function editDistance(a, b) {
  if (a === b) return 0;
  const n = b.length;
  let before = new Uint16Array(n + 1);
  let prev = new Uint16Array(n + 1);
  let cur = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      cur[j] = v;
    }
    [before, prev, cur] = [prev, cur, before];
  }
  return prev[n];
}

// src/domain/partsVocab.ts
var V = [
  // Brakes
  { en: "FRONT BRAKE PADS", ru: [["передн", "тормоз", "колодк"], ["передн", "колодк"]] },
  { en: "REAR BRAKE PADS", ru: [["задн", "тормоз", "колодк"], ["задн", "колодк"]] },
  { en: "BRAKE PADS", ru: [["тормоз", "колодк"], ["колодк"]] },
  { en: "FRONT BRAKE DISCS", ru: [["передн", "тормоз", "диск"], ["передн", "диск"]] },
  { en: "REAR BRAKE DISCS", ru: [["задн", "тормоз", "диск"], ["задн", "диск"]] },
  { en: "BRAKE DISCS", ru: [["тормоз", "диск"]] },
  { en: "BRAKE SHOES", ru: [["барабан", "колодк"], ["тормоз", "барабан", "колодк"]] },
  { en: "BRAKE DRUM", ru: [["тормоз", "барабан"]] },
  { en: "BRAKE CALIPER", ru: [["суппорт"], ["тормоз", "суппорт"]] },
  { en: "BRAKE CALIPER REPAIR KIT", ru: [["ремкомплект", "суппорт"]] },
  { en: "BRAKE HOSE", ru: [["тормоз", "шланг"]] },
  { en: "BRAKE MASTER CYLINDER", ru: [["главн", "тормоз", "цилиндр"]] },
  { en: "BRAKE BOOSTER", ru: [["вакуум", "усилител"], ["усилител", "тормоз"], ["вакуум", "усилител", "тормоз"]] },
  { en: "BRAKE FLUID", ru: [["тормоз", "жидкост"]] },
  { en: "HANDBRAKE CABLE", ru: [["трос", "ручник"], ["трос", "стояночн", "тормоз"], ["трос", "ручн", "тормоз"]] },
  { en: "ABS SENSOR", ru: [["датчик", "абс"], ["датчик", "abs"]] },
  { en: "BRAKE PAD WEAR SENSOR", ru: [["датчик", "износ", "колодк"]] },
  // Engine service
  { en: "ENGINE OIL", ru: [["моторн", "масл"], ["масл", "двигател"], ["масл", "мотор"]] },
  { en: "OIL FILTER", ru: [["масл", "фильтр"]] },
  { en: "AIR FILTER", ru: [["воздуш", "фильтр"]] },
  { en: "CABIN FILTER", ru: [["салон", "фильтр"]] },
  { en: "FUEL FILTER", ru: [["топлив", "фильтр"]] },
  { en: "SPARK PLUGS", ru: [["свеч", "зажиган"], ["свеч"]] },
  { en: "GLOW PLUGS", ru: [["свеч", "накал"], ["свеч", "накаливан"]] },
  { en: "IGNITION COIL", ru: [["катушк", "зажиган"], ["катушк"]] },
  { en: "OIL DRAIN PLUG", ru: [["сливн", "пробк"], ["пробк", "поддон"]] },
  { en: "DRAIN PLUG WASHER", ru: [["шайб", "сливн", "пробк"], ["шайб", "пробк"]] },
  { en: "TIMING BELT", ru: [["ремен", "грм"]] },
  { en: "TIMING BELT KIT", ru: [["комплект", "ремен", "грм"], ["комплект", "грм"]] },
  { en: "TIMING CHAIN", ru: [["цеп", "грм"]] },
  { en: "TIMING CHAIN KIT", ru: [["комплект", "цеп", "грм"]] },
  { en: "ALTERNATOR BELT", ru: [["ремен", "генератор"]] },
  { en: "SERPENTINE BELT", ru: [["приводн", "ремен"], ["ремен", "навесн"], ["поликлинов", "ремен"]] },
  { en: "AC BELT", ru: [["ремен", "кондиционер"]] },
  { en: "BELT TENSIONER", ru: [["натяжител", "ремн"], ["ролик", "натяжител"], ["натяжн", "ролик"], ["натяжител"]] },
  { en: "IDLER PULLEY", ru: [["обводн", "ролик"], ["паразитн", "ролик"]] },
  { en: "VALVE COVER GASKET", ru: [["прокладк", "клапанн", "крышк"]] },
  { en: "HEAD GASKET", ru: [["прокладк", "гбц"], ["прокладк", "головк", "блок"], ["прокладк", "головк"]] },
  { en: "OIL PAN GASKET", ru: [["прокладк", "поддон"]] },
  { en: "INTAKE MANIFOLD GASKET", ru: [["прокладк", "впускн", "коллектор"]] },
  { en: "EXHAUST MANIFOLD GASKET", ru: [["прокладк", "выпускн", "коллектор"]] },
  { en: "ENGINE MOUNT", ru: [["подушк", "двигател"], ["опор", "двигател"], ["подушк", "мотор"]] },
  { en: "GEARBOX MOUNT", ru: [["подушк", "кпп"], ["подушк", "коробк"], ["опор", "кпп"]] },
  { en: "CRANKSHAFT OIL SEAL", ru: [["сальник", "коленвал"]] },
  { en: "CAMSHAFT OIL SEAL", ru: [["сальник", "распредвал"]] },
  { en: "VALVE STEM SEALS", ru: [["маслосъемн", "колпачк"], ["сальник", "клапан"]] },
  { en: "PCV VALVE", ru: [["клапан", "вентиляц", "картер"], ["клапан", "pcv"]] },
  { en: "EGR VALVE", ru: [["клапан", "егр"], ["клапан", "egr"]] },
  { en: "THROTTLE BODY", ru: [["дроссел", "заслонк"], ["дроссел"]] },
  { en: "MAF SENSOR", ru: [["датчик", "массов", "расход", "воздух"], ["дмрв"], ["датчик", "расход", "воздух"]] },
  { en: "MAP SENSOR", ru: [["датчик", "абсолютн", "давлен"], ["датчик", "map"]] },
  { en: "OXYGEN SENSOR", ru: [["лямбд", "зонд"], ["кислородн", "датчик"], ["лямбд"]] },
  { en: "CAMSHAFT SENSOR", ru: [["датчик", "распредвал"]] },
  { en: "CRANKSHAFT SENSOR", ru: [["датчик", "коленвал"]] },
  { en: "KNOCK SENSOR", ru: [["датчик", "детонац"]] },
  { en: "COOLANT TEMPERATURE SENSOR", ru: [["датчик", "температур", "охлаждающ"], ["датчик", "температур", "антифриз"], ["датчик", "температур"]] },
  { en: "OIL PRESSURE SENSOR", ru: [["датчик", "давлен", "масл"]] },
  { en: "FUEL INJECTOR", ru: [["форсунк"], ["топлив", "форсунк"]] },
  { en: "DIESEL INJECTOR", ru: [["дизел", "форсунк"]] },
  { en: "FUEL PUMP", ru: [["топлив", "насос"], ["бензонасос"]] },
  { en: "HIGH PRESSURE FUEL PUMP", ru: [["тнвд"], ["насос", "высок", "давлен"]] },
  { en: "TURBOCHARGER", ru: [["турбин"], ["турбокомпрессор"], ["турб"]] },
  { en: "INTERCOOLER", ru: [["интеркулер"]] },
  { en: "AIR INTAKE HOSE", ru: [["патрубок", "воздуш"], ["впускн", "патрубок"], ["гофр", "воздуш"]] },
  { en: "DPF FILTER", ru: [["сажев", "фильтр"], ["фильтр", "dpf"]] },
  // Cooling
  { en: "RADIATOR", ru: [["радиатор", "охлажден"], ["радиатор"]] },
  { en: "RADIATOR CAP", ru: [["крышк", "радиатор"], ["пробк", "радиатор"]] },
  { en: "RADIATOR HOSE", ru: [["патрубок", "радиатор"], ["шланг", "радиатор"]] },
  { en: "THERMOSTAT", ru: [["термостат"]] },
  { en: "WATER PUMP", ru: [["помп"], ["водян", "насос"]] },
  { en: "RADIATOR FAN", ru: [["вентилятор", "радиатор"], ["вентилятор", "охлажден"]] },
  { en: "FAN CLUTCH", ru: [["вискомуфт"], ["муфт", "вентилятор"], ["гидромуфт"]] },
  { en: "COOLANT", ru: [["антифриз"], ["охлаждающ", "жидкост"], ["тосол"]] },
  { en: "EXPANSION TANK", ru: [["расширител", "бачок"]] },
  // Air conditioning
  { en: "AC COMPRESSOR", ru: [["компрессор", "кондиционер"], ["компрессор"]] },
  { en: "AC CONDENSER", ru: [["конденсатор"], ["радиатор", "кондиционер"]] },
  { en: "AC EVAPORATOR", ru: [["испарител"]] },
  { en: "AC EXPANSION VALVE", ru: [["расширител", "клапан"], ["трв"], ["клапан", "трв"]] },
  { en: "AC RECEIVER DRIER", ru: [["осушител"], ["осушител", "кондиционер"]] },
  { en: "BLOWER MOTOR", ru: [["мотор", "печк"], ["вентилятор", "печк"], ["мотор", "отопител"], ["моторчик", "печк"]] },
  { en: "BLOWER RESISTOR", ru: [["резистор", "печк"], ["реостат", "печк"], ["резистор", "отопител"]] },
  { en: "HEATER CORE", ru: [["радиатор", "печк"], ["радиатор", "отопител"]] },
  { en: "AC GAS", ru: [["фреон"], ["газ", "кондиционер"], ["хладагент"]] },
  { en: "AC HOSE", ru: [["шланг", "кондиционер"], ["трубк", "кондиционер"]] },
  { en: "AC PRESSURE SENSOR", ru: [["датчик", "давлен", "кондиционер"]] },
  { en: "AC COMPRESSOR CLUTCH", ru: [["муфт", "компрессор"]] },
  // Suspension and steering
  { en: "FRONT SHOCK ABSORBERS", ru: [["передн", "амортизатор"], ["передн", "стойк", "амортизатор"]] },
  { en: "REAR SHOCK ABSORBERS", ru: [["задн", "амортизатор"]] },
  { en: "SHOCK ABSORBER", ru: [["амортизатор"]] },
  { en: "STRUT MOUNT", ru: [["опор", "амортизатор"], ["опорн", "подшипник"], ["опор", "стойк"]] },
  { en: "COIL SPRING", ru: [["пружин"], ["пружин", "подвеск"]] },
  { en: "LOWER CONTROL ARM", ru: [["нижн", "рычаг"]] },
  { en: "UPPER CONTROL ARM", ru: [["верхн", "рычаг"]] },
  { en: "CONTROL ARM", ru: [["рычаг"], ["рычаг", "подвеск"]] },
  { en: "BALL JOINT", ru: [["шаров", "опор"], ["шаров"]] },
  { en: "TIE ROD END", ru: [["наконечник", "рулев", "тяг"], ["наконечник", "рулев"], ["наконечник"]] },
  { en: "TIE ROD", ru: [["рулев", "тяг"]] },
  { en: "STABILIZER LINK", ru: [["стойк", "стабилизатор"], ["линк", "стабилизатор"], ["линк"], ["тяг", "стабилизатор"]] },
  { en: "STABILIZER BUSHING", ru: [["втулк", "стабилизатор"]] },
  { en: "CONTROL ARM BUSHING", ru: [["сайлентблок", "рычаг"], ["сайлентблок"]] },
  { en: "WHEEL BEARING", ru: [["ступичн", "подшипник"], ["подшипник", "ступиц"]] },
  { en: "WHEEL HUB", ru: [["ступиц"]] },
  { en: "CV JOINT", ru: [["шрус"], ["гранат"]] },
  { en: "CV BOOT", ru: [["пыльник", "шрус"], ["пыльник", "гранат"]] },
  { en: "DRIVE SHAFT", ru: [["привод", "вал"], ["полуос"], ["привод"]] },
  { en: "PROPELLER SHAFT", ru: [["кардан"], ["кардан", "вал"]] },
  { en: "STEERING RACK", ru: [["рулев", "рейк"]] },
  { en: "STEERING RACK BOOT", ru: [["пыльник", "рулев", "рейк"], ["пыльник", "рейк"]] },
  { en: "POWER STEERING PUMP", ru: [["насос", "гур"], ["гур", "насос"], ["насос", "гидроусилител"]] },
  { en: "POWER STEERING FLUID", ru: [["жидкост", "гур"], ["масл", "гур"]] },
  { en: "POWER STEERING HOSE", ru: [["шланг", "гур"], ["трубк", "гур"]] },
  // Transmission
  { en: "CLUTCH KIT", ru: [["комплект", "сцеплен"], ["сцеплен"]] },
  { en: "CLUTCH DISC", ru: [["диск", "сцеплен"]] },
  { en: "CLUTCH PRESSURE PLATE", ru: [["корзин", "сцеплен"]] },
  { en: "CLUTCH RELEASE BEARING", ru: [["выжимн", "подшипник"]] },
  { en: "CLUTCH MASTER CYLINDER", ru: [["главн", "цилиндр", "сцеплен"]] },
  { en: "CLUTCH SLAVE CYLINDER", ru: [["рабоч", "цилиндр", "сцеплен"]] },
  { en: "FLYWHEEL", ru: [["маховик"]] },
  { en: "GEARBOX OIL", ru: [["масл", "кпп"], ["масл", "коробк"], ["трансмиссион", "масл"]] },
  { en: "ATF", ru: [["масл", "акпп"], ["жидкост", "акпп"], ["atf"]] },
  { en: "TRANSMISSION FILTER", ru: [["фильтр", "акпп"], ["фильтр", "коробк"]] },
  { en: "TRANSMISSION PAN GASKET", ru: [["прокладк", "поддон", "акпп"]] },
  { en: "DIFFERENTIAL OIL", ru: [["масл", "редуктор"], ["масл", "мост"], ["масл", "дифференциал"]] },
  { en: "TRANSFER CASE OIL", ru: [["масл", "раздатк"], ["масл", "раздаточн"]] },
  // Electrical
  { en: "BATTERY", ru: [["аккумулятор"], ["акб"]] },
  { en: "ALTERNATOR", ru: [["генератор"]] },
  { en: "STARTER MOTOR", ru: [["стартер"]] },
  { en: "HEADLIGHT", ru: [["фар"], ["передн", "фар"]] },
  { en: "HEADLIGHT BULB", ru: [["лампочк", "фар"], ["ламп", "фар"], ["лампочк", "ближн"], ["ламп", "ближн"]] },
  { en: "TAIL LIGHT", ru: [["задн", "фонар"], ["фонар"]] },
  { en: "FOG LIGHT", ru: [["противотуман", "фар"], ["птф"], ["противотуманк"]] },
  { en: "HORN", ru: [["звуков", "сигнал"], ["клаксон"], ["гудок"]] },
  { en: "WIPER BLADES", ru: [["дворник"], ["щетк", "стеклоочистител"], ["щетк", "дворник"], ["щетк"]] },
  { en: "WIPER MOTOR", ru: [["мотор", "дворник"], ["моторчик", "дворник"], ["мотор", "стеклоочистител"]] },
  { en: "WASHER PUMP", ru: [["насос", "омывател"], ["моторчик", "омывател"]] },
  { en: "WINDOW REGULATOR", ru: [["стеклоподъемник"]] },
  { en: "WINDOW MOTOR", ru: [["мотор", "стеклоподъемник"], ["моторчик", "стеклоподъемник"]] },
  { en: "DOOR LOCK ACTUATOR", ru: [["замок", "двер"], ["актуатор", "замк"], ["актуатор", "двер"]] },
  { en: "FUSE", ru: [["предохранител"]] },
  { en: "RELAY", ru: [["реле"]] },
  { en: "IGNITION SWITCH", ru: [["замок", "зажиган"]] },
  { en: "PARKING SENSOR", ru: [["парктроник"], ["датчик", "парковк"]] },
  { en: "REVERSE CAMERA", ru: [["камер", "задн", "вид"], ["камер", "заднего"]] },
  { en: "KEY BATTERY", ru: [["батарейк", "ключ"]] },
  { en: "REMOTE KEY", ru: [["ключ"], ["брелок"]] },
  { en: "BATTERY TERMINAL", ru: [["клемм", "аккумулятор"], ["клемм"]] },
  // Exhaust
  { en: "CATALYTIC CONVERTER", ru: [["катализатор"]] },
  { en: "MUFFLER", ru: [["глушител"]] },
  { en: "EXHAUST PIPE", ru: [["выхлопн", "труб"], ["труб", "глушител"]] },
  { en: "EXHAUST GASKET", ru: [["прокладк", "глушител"], ["прокладк", "выхлопн"]] },
  { en: "EXHAUST FLEX PIPE", ru: [["гофр", "глушител"], ["гофр"]] },
  // Body
  { en: "FRONT BUMPER", ru: [["передн", "бампер"]] },
  { en: "REAR BUMPER", ru: [["задн", "бампер"]] },
  { en: "BUMPER", ru: [["бампер"]] },
  { en: "FENDER", ru: [["крыл"]] },
  { en: "BONNET", ru: [["капот"]] },
  { en: "GRILLE", ru: [["решетк", "радиатор"], ["решетк"]] },
  { en: "SIDE MIRROR", ru: [["зеркал"], ["боков", "зеркал"]] },
  { en: "MIRROR GLASS", ru: [["стекл", "зеркал"], ["зеркальн", "элемент"]] },
  { en: "DOOR HANDLE", ru: [["ручк", "двер"]] },
  { en: "WINDSHIELD", ru: [["лобов", "стекл"]] },
  { en: "BONNET STRUT", ru: [["амортизатор", "капот"], ["упор", "капот"]] },
  { en: "TAILGATE STRUT", ru: [["амортизатор", "багажник"], ["упор", "багажник"]] },
  { en: "FUEL CAP", ru: [["крышк", "бензобак"], ["крышк", "бак"], ["крышк", "топливн", "бак"]] },
  { en: "DOOR", ru: [["двер"]] },
  // Wheels and tyres
  { en: "TYRE", ru: [["шин"], ["покрышк"], ["резин"]] },
  { en: "WHEEL RIM", ru: [["колесн", "диск"], ["лит", "диск"]] },
  { en: "WHEEL NUT", ru: [["гайк", "колес"]] },
  { en: "WHEEL BOLT", ru: [["болт", "колес"]] },
  { en: "TPMS SENSOR", ru: [["датчик", "давлен", "шин"]] },
  // Fluids and small things
  { en: "WINDSHIELD WASHER FLUID", ru: [["жидкост", "омывател"], ["омывайк"]] },
  { en: "GREASE", ru: [["смазк"]] },
  { en: "BRAKE CLEANER", ru: [["очистител", "тормоз"]] },
  { en: "HYBRID BATTERY", ru: [["гибридн", "батаре"], ["высоковольтн", "батаре"], ["гибридн", "аккумулятор"]] }
];
var EN_ALIAS = { disk: "disc", rotor: "disc", tire: "tyre", hood: "bonnet", windscreen: "windshield", absorber: "absorber", shocks: "shock", damper: "absorber", dampers: "absorber", pulley: "pulley", ac: "ac", "a/c": "ac", aircon: "ac", airconditioning: "ac", lamp: "light", lamps: "light", bulbs: "bulb", plugs: "plug", trans: "transmission", gear: "gearbox", antifreeze: "coolant" };
var EN_TYPOS = { deferntial: "differential", defrential: "differential", diffrential: "differential", diferential: "differential", differntial: "differential", defferential: "differential", deferential: "differential" };
var EN_MODS = { lh: "LH", left: "LH", rh: "RH", right: "RH", kit: "KIT", set: "SET", pair: "SET", pcs: "", pc: "", x2: "", x4: "", "2pcs": "", "4pcs": "" };
var RU_MODS = [["лев", "LH"], ["прав", "RH"], ["комплект", "KIT"], ["набор", "SET"], ["шт", ""], ["пар", "SET"]];
function enWord(w) {
  let x = w.toLowerCase();
  if (EN_ALIAS[x]) return EN_ALIAS[x];
  if (x.length > 3 && !x.endsWith("ss")) {
    if (x.endsWith("ies")) x = `${x.slice(0, -3)}y`;
    else if (/(sh|ch|x|s)es$/.test(x)) x = x.slice(0, -2);
    else if (x.endsWith("s")) x = x.slice(0, -1);
  }
  return EN_ALIAS[x] ?? x;
}
var EN_WORDS = new Set(V.flatMap((e) => e.en.toLowerCase().split(" ").map(enWord)));
var RU_STEMS = [...new Set(V.flatMap((e) => e.ru.flat()))];
var cyr = (s) => /[а-яё]/i.test(s);
var norm = (s) => s.toLowerCase().replace(/ё/g, "е");
var slack = (len) => len >= 9 ? 2 : len >= 5 ? 1 : 0;
function nearEn(typed) {
  const w = enWord(typed);
  const typo = EN_TYPOS[typed.toLowerCase()];
  if (typo) return { word: typo, exact: false };
  if (EN_WORDS.has(w)) return { word: w, exact: true };
  let best = "";
  let bestD = 3;
  for (const k of EN_WORDS) {
    if (Math.abs(k.length - w.length) > 2) continue;
    const d = editDistance(w, k);
    if (d < bestD && d <= slack(Math.max(w.length, k.length))) {
      best = k;
      bestD = d;
    }
  }
  return { word: best, exact: false };
}
function nearRu(typed) {
  const w = norm(typed);
  const exact = RU_STEMS.filter((s) => w.startsWith(s)).sort((a, b) => b.length - a.length)[0];
  if (exact) return { stem: exact, exact: true, fixed: typed };
  for (const s of RU_STEMS) {
    if (w.length <= s.length) continue;
    const i = [...s].findIndex((ch, k) => w[k] !== ch);
    if (i > 0 && /[аеёиоуыэюя]/.test(w[i]) && w.slice(0, i) + w.slice(i + 1, s.length + 1) === s) return { stem: s, exact: true, fixed: typed };
  }
  const begun = w.length >= 4 ? RU_STEMS.filter((s) => s.length > w.length && s.startsWith(w)).sort((a, b) => a.length - b.length)[0] : void 0;
  if (begun) return { stem: begun, exact: true, fixed: typed };
  let best = "";
  let bestD = 3;
  let cut3 = 0;
  for (const s of RU_STEMS) {
    if (s.length < 5 || w.length < s.length - 1) continue;
    for (const n of [s.length, s.length - 1, s.length + 1]) {
      if (n > w.length) continue;
      const d = editDistance(w.slice(0, n), s);
      if (d < bestD && d <= slack(s.length)) {
        best = s;
        bestD = d;
        cut3 = n;
      }
    }
  }
  if (!best) return { stem: "", exact: false, fixed: typed };
  return { stem: best, exact: false, fixed: best + w.slice(cut3) };
}
function unwrapped(w) {
  const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su.exec(w);
  return [m[1], m[2], m[3]];
}
var sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function matchPartName(typed) {
  const words = typed.trim().split(/\s+/).filter(Boolean);
  const none = { fixed: lineName(typed.trim()), english: "", known: false, changed: false };
  if (!words.length) return none;
  const russian = cyr(typed);
  const fixedWords = [];
  const parts = [];
  let changed = false;
  for (const typedWord of words) {
    const [before, w, after] = unwrapped(typedWord);
    if (!w) return none;
    if (/\d/.test(w) || /^[a-z]$/i.test(w)) {
      fixedWords.push(typedWord);
      continue;
    }
    if (russian && cyr(w)) {
      const mod = RU_MODS.find(([stem]) => norm(w).startsWith(stem))?.[1];
      const r = nearRu(w);
      if (!r.stem && mod === void 0) return none;
      if (r.stem && !r.exact) changed = true;
      fixedWords.push(r.stem && !r.exact ? before + r.fixed + after : typedWord);
      parts.push({ key: r.stem || void 0, mod });
    } else {
      const lw = w.toLowerCase();
      const mod = lw in EN_MODS ? EN_MODS[lw] : void 0;
      const r = mod === void 0 ? nearEn(w) : { word: EN_WORDS.has(enWord(lw)) ? enWord(lw) : "", exact: true };
      if (!r.word && mod === void 0) return none;
      if (r.word && !r.exact) changed = true;
      fixedWords.push(r.word && !r.exact ? before + r.word + after : typedWord);
      parts.push({ key: r.word || void 0, mod });
    }
  }
  const find = (keys) => keys.length ? V.find((e) => russian ? e.ru.some((set) => sameSet(set, keys)) : sameSet(e.en.toLowerCase().split(" ").map(enWord), keys)) : void 0;
  let entry = find(parts.flatMap((p) => p.key ? [p.key] : []));
  let used = (p) => !!p.key;
  if (!entry) {
    entry = find(parts.flatMap((p) => p.key && p.mod === void 0 ? [p.key] : []));
    used = (p) => !!p.key && p.mod === void 0;
  }
  const mods = [...new Set(parts.flatMap((p) => p.mod && !used(p) ? [p.mod] : []))];
  const fixed = lineName(fixedWords.join(" "));
  const english = entry ? lineName([entry.en, ...mods.filter((m) => !entry.en.split(" ").includes(m))].join(" ")) : "";
  return { fixed, english, known: true, changed };
}

// src/domain/parts/spec.ts
var SPOT = {
  FRONT: "FRONT",
  FR: "FRONT",
  FRT: "FRONT",
  FRONTAL: "FRONT",
  REAR: "REAR",
  BACK: "REAR",
  LEFT: "LEFT",
  LH: "LEFT",
  LHS: "LEFT",
  DRIVERSIDE: "LEFT",
  RIGHT: "RIGHT",
  RH: "RIGHT",
  RHS: "RIGHT",
  UPPER: "UPPER",
  UP: "UPPER",
  TOP: "UPPER",
  LOWER: "LOWER",
  LWR: "LOWER",
  LOW: "LOWER",
  BOTTOM: "LOWER",
  INNER: "INNER",
  INSIDE: "INNER",
  INTERNAL: "INNER",
  INR: "INNER",
  OUTER: "OUTER",
  OUTSIDE: "OUTER",
  EXTERNAL: "OUTER",
  OTR: "OUTER"
};
var SPOT_RU = [
  ["передн", "FRONT"],
  ["перед", "FRONT"],
  ["задн", "REAR"],
  ["зад", "REAR"],
  ["лев", "LEFT"],
  ["прав", "RIGHT"],
  ["верхн", "UPPER"],
  ["нижн", "LOWER"],
  ["внутрен", "INNER"],
  ["наружн", "OUTER"],
  ["внешн", "OUTER"]
];
var SPOT_WORDS = ["FRONT", "REAR", "LEFT", "RIGHT", "UPPER", "LOWER", "INNER", "OUTER"];
var SPOTS = new Set(SPOT_WORDS);
var EMPTY = /* @__PURE__ */ new Set(["THE", "AND", "OF", "FOR", "A", "AN", "WITH", "SIDE", "SIDES", "GENUINE", "ORIGINAL", "ORG", "OEM", "AFTERMARKET", "COPY", "DUPLICATE", "USED", "NEW", "NO", "NOS", "PC", "PCS", "PIECE", "PIECES", "REPLACE", "REPLACEMENT", "И", "НА", "ДЛЯ", "С"]);
var ALIAS = {
  CRANKSHAFT: "CRANK",
  CAMSHAFT: "CAM",
  ABSORBER: "SHOCK",
  STRUT: "SHOCK",
  DISK: "DISC",
  ROTOR: "DISC",
  GEARBOX: "GEAR",
  TRANSMISSION: "GEAR",
  MOUNTING: "MOUNT",
  HEADLAMP: "HEADLIGHT",
  TAILLAMP: "TAILLIGHT",
  BUSHING: "BUSH",
  CV: "CV",
  AXLE: "SHAFT",
  CONDITIONER: "AC",
  TYRE: "TIRE",
  AIRCON: "AC"
};
var cyr2 = (s) => /[а-яё]/i.test(s);
function single(w) {
  if (w.length <= 3 || w.endsWith("SS") || /\d/.test(w)) return w;
  if (w.endsWith("IES")) return `${w.slice(0, -3)}Y`;
  if (/(SH|CH|X|S)ES$/.test(w)) return w.slice(0, -2);
  return w.endsWith("S") ? w.slice(0, -1) : w;
}
function wordsOf(name, loose = false) {
  const raw = name.trim();
  const m = matchPartName(raw);
  const said = cyr2(raw) ? m.english || raw : loose && m.known ? m.fixed || raw : raw;
  const upper = said.toUpperCase().replace(/\bL\s*[/&+]\s*R\b/g, " LEFT RIGHT ").replace(/\bBOTH\b/g, /\b(LEFT|RIGHT|LH|RH)\b/i.test(name) ? " " : " LEFT RIGHT ").replace(/\bL\s*\/\s*H\b/g, " LEFT ").replace(/\bR\s*\/\s*H\b/g, " RIGHT ").replace(/\bA\s*\/\s*C\b/g, " AC ").replace(/\bF\/R\b/g, " FRONT ");
  const what2 = /* @__PURE__ */ new Set();
  const spots = /* @__PURE__ */ new Set();
  for (const w of upper.split(/[^A-ZА-ЯЁ0-9]+/).filter(Boolean)) {
    const ru = cyr2(w) ? SPOT_RU.find(([stem]) => w.toLowerCase().replace(/ё/g, "е").startsWith(stem)) : void 0;
    const spot = SPOT[w] ?? ru?.[1];
    if (spot) {
      spots.add(spot);
      continue;
    }
    if (EMPTY.has(w)) continue;
    const s = single(w);
    if (!EMPTY.has(s)) what2.add(ALIAS[s] ?? s);
  }
  if (cyr2(raw))
    for (const w of raw.toLowerCase().replace(/ё/g, "е").split(/[^а-яa-z0-9]+/)) {
      const spot = SPOT_RU.find(([stem]) => w.startsWith(stem));
      if (spot) spots.add(spot[1]);
    }
  return { what: [...what2].sort(), spots: SPOT_WORDS.filter((s) => spots.has(s)) };
}
var key = (name) => {
  const w = wordsOf(name);
  return `${w.what.join(" ")}|${w.spots.join(" ")}`;
};
var sameName = (a, b) => a.trim().toUpperCase() === b.trim().toUpperCase() || key(a) === key(b);
var cut = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
var vinKey = (v) => cut(v, 40).toUpperCase().replace(/[^A-Z0-9]/g, "");
function sameCar(a, b) {
  const va = vinKey(a.vin);
  const vb = vinKey(b.vin);
  if (va && vb) return va === vb;
  const plate = (c) => cut(c.plate, 40).toUpperCase();
  if (a.id && b.id && a.id === b.id) return true;
  if (plate(a) && plate(b)) return plate(a) === plate(b);
  return !a.id || !b.id || a.id === b.id;
}
function samePnOrNew(was, is) {
  const a = pnKeys(was);
  if (!a.length) return true;
  const b = pnKeys(is);
  return b.length ? a[0] === b[0] : false;
}
var attrsKey = (a) => Object.entries(a ?? {}).filter(([, v]) => v).sort(([x], [y]) => x < y ? -1 : 1).map(([k, v]) => `${k}=${v.toUpperCase()}`).join(";");
function specChanges(was, is) {
  const out = [];
  if (!sameName(was.name, is.name)) out.push("name");
  if (was.qty !== is.qty) out.push("qty");
  if (!samePnOrNew(was.pn, is.pn)) out.push("pn");
  if (attrsKey(was.attrs) !== attrsKey(is.attrs)) out.push("attrs");
  if (!sameCar(was.car, is.car)) out.push("car");
  return out;
}
function markOf(text) {
  let a = 3735928559;
  let b = 1103547991;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
  b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
function specMark(s) {
  return markOf([key(s.name), s.qty, pnKey(s.pn), attrsKey(s.attrs), vinKey(s.car.vin), s.car.id ?? ""].join("¦"));
}
function nameWith(name, spots) {
  const have = new Set(wordsOf(name).spots);
  const add = [...new Set(spots.flatMap((s) => s === "BOTH" ? ["LEFT", "RIGHT"] : [s]))].filter((s) => SPOTS.has(s) && !have.has(s));
  const before = add.filter((s) => s !== "LEFT" && s !== "RIGHT").sort((a, b) => SPOT_WORDS.indexOf(a) - SPOT_WORDS.indexOf(b));
  const sides = add.filter((s) => s === "LEFT" || s === "RIGHT").sort();
  return cut([...before, name.trim(), sides.length === 2 ? "LEFT AND RIGHT" : sides[0]].filter(Boolean).join(" "), 120);
}
function specDiff(a, b) {
  const out = [];
  if (a.name && b.name && !sameName(a.name, b.name)) {
    const x = wordsOf(a.name);
    const y = wordsOf(b.name);
    if (x.what.join(" ") === y.what.join(" ")) out.push({ field: "spot", a: x.spots.join(" ") || "—", b: y.spots.join(" ") || "—" });
    else out.push({ field: "name", a: a.name, b: b.name });
  }
  if (a.qty !== void 0 && b.qty !== void 0 && a.qty !== b.qty) out.push({ field: "qty", a: String(a.qty), b: String(b.qty) });
  const pa = pnKeys(a.pn);
  const pb = pnKeys(b.pn);
  if (pa.length && pb.length && !pa.some((k) => pb.includes(k))) out.push({ field: "pn", a: a.pn, b: b.pn });
  if (a.car && b.car && !sameCar(a.car, b.car)) out.push({ field: "car", a: a.car.vin || a.car.plate || "—", b: b.car.vin || b.car.plate || "—" });
  return out;
}
function cleanSpec(s) {
  const name = cut(s?.name, 120).toUpperCase();
  if (name.length < 2) return void 0;
  const qty = Number(s?.qty);
  const car = s?.car ?? {};
  const attrs = Object.fromEntries(
    Object.entries(s?.attrs ?? {}).slice(0, 16).map(([k, v]) => [cut(k, 32), cut(v, 80)]).filter(([k, v]) => k && v)
  );
  const pn = cut(s?.pn, 60);
  return {
    name,
    qty: Number.isFinite(qty) && qty > 0 && qty <= 999 ? Math.round(qty * 100) / 100 : 1,
    ...s?.unit ? { unit: cut(s.unit, 8) } : {},
    ...pnKeys(pn).length ? { pn } : {},
    ...Object.keys(attrs).length ? { attrs } : {},
    car: {
      ...car.id ? { id: cut(car.id, 64) } : {},
      ...car.vin ? { vin: cut(car.vin, 40) } : {},
      ...car.plate ? { plate: cut(car.plate, 40) } : {},
      ...car.make ? { make: cut(car.make, 40) } : {},
      ...car.model ? { model: cut(car.model, 60) } : {},
      ...Number(car.year) ? { year: Number(car.year) } : {},
      ...car.engine ? { engine: cut(car.engine, 60) } : {}
    }
  };
}

// src/domain/parts/guide.ts
var o = (label, where, v = label.toLowerCase().replace(/[^a-z0-9]+/g, "_")) => ({ v, label, ...where ? { where } : {} });
var LR = [o("LEFT", "Driver’s side (left-hand drive)"), o("RIGHT", "Passenger’s side"), o("BOTH SIDES", void 0, "both")];
var ASK = {
  end: { k: "end", label: "Front or rear?", kind: "pick", role: "spot", need: true, options: [o("FRONT"), o("REAR")] },
  sealEnd: { k: "end", label: "Front or rear?", kind: "pick", role: "spot", need: true, options: [o("FRONT", "Timing side of the engine"), o("REAR", "Gearbox side of the engine")] },
  side: { k: "side", label: "Left or right?", kind: "pick", role: "spot", need: true, options: LR },
  level: { k: "level", label: "Upper or lower?", kind: "pick", role: "spot", need: true, options: [o("UPPER"), o("LOWER"), o("ONLY ONE ON THIS CAR", void 0, "one")] },
  depth: { k: "depth", label: "Inner or outer?", kind: "pick", role: "spot", need: true, options: [o("INNER", "At the gearbox or rack"), o("OUTER", "At the wheel")] },
  lamp: { k: "lamp", label: "Which lamp type?", kind: "pick", role: "spec", need: true, options: [o("HALOGEN"), o("XENON"), o("LED")] },
  wear: { k: "wear", label: "With the wear sensor?", kind: "pick", role: "spec", need: false, options: [o("YES"), o("NO")] },
  litres: { k: "litres", label: "How many litres?", kind: "number", role: "spec", need: false, unit: "L", min: 0.5, max: 40 },
  grade: { k: "grade", label: "Which grade?", kind: "text", role: "spec", need: false },
  size: { k: "size", label: "What size?", kind: "text", role: "spec", need: true },
  motor: { k: "motor", label: "The motor only or the whole assembly?", kind: "pick", role: "spec", need: true, options: [o("MOTOR ONLY"), o("COMPLETE ASSEMBLY")] },
  bank: { k: "bank", label: "Which cylinder bank?", kind: "pick", role: "spec", need: true, options: [o("BANK 1"), o("BANK 2")] },
  cat: { k: "cat", label: "Before or after the catalyst?", kind: "pick", role: "spec", need: true, options: [o("BEFORE THE CATALYST"), o("AFTER THE CATALYST")] }
};
var WHICH = {
  BEARING: ["WHEEL BEARING", "GEARBOX BEARING", "ALTERNATOR BEARING", "AC COMPRESSOR BEARING", "PROPELLER SHAFT CENTER BEARING", "CLUTCH RELEASE BEARING"],
  SENSOR: ["ABS SENSOR", "OXYGEN SENSOR", "CRANKSHAFT POSITION SENSOR", "CAMSHAFT POSITION SENSOR", "COOLANT TEMPERATURE SENSOR", "OIL PRESSURE SENSOR", "KNOCK SENSOR", "AIR FLOW SENSOR", "PARKING SENSOR"],
  SEAL: ["CRANKSHAFT SEAL", "CAMSHAFT SEAL", "GEARBOX SHAFT SEAL", "DIFFERENTIAL SEAL", "WHEEL HUB SEAL"],
  GASKET: ["CYLINDER HEAD GASKET", "VALVE COVER GASKET", "OIL PAN GASKET", "INTAKE MANIFOLD GASKET", "EXHAUST MANIFOLD GASKET", "FULL ENGINE GASKET SET"],
  HOSE: ["UPPER RADIATOR HOSE", "LOWER RADIATOR HOSE", "HEATER HOSE", "BRAKE HOSE", "POWER STEERING HOSE", "AC HOSE", "FUEL HOSE"],
  BELT: ["TIMING BELT", "SERPENTINE BELT", "AC BELT"],
  PUMP: ["WATER PUMP", "FUEL PUMP", "OIL PUMP", "POWER STEERING PUMP", "WASHER PUMP"],
  VALVE: ["INTAKE VALVE", "EXHAUST VALVE", "EGR VALVE", "PCV VALVE", "VVT SOLENOID VALVE", "AC EXPANSION VALVE"],
  FILTER: ["OIL FILTER", "AIR FILTER", "CABIN FILTER", "FUEL FILTER", "GEARBOX FILTER"],
  MOTOR: ["STARTER MOTOR", "AC BLOWER MOTOR", "RADIATOR FAN MOTOR", "WINDOW MOTOR", "WIPER MOTOR"],
  SWITCH: ["WINDOW SWITCH", "BRAKE LIGHT SWITCH", "IGNITION SWITCH"],
  LIGHT: ["HEADLIGHT", "TAILLIGHT", "FOG LIGHT"],
  MOUNT: ["ENGINE MOUNT", "GEARBOX MOUNT", "SHOCK ABSORBER MOUNT"],
  BUSH: ["CONTROL ARM BUSH", "STABILIZER BUSH", "SUBFRAME BUSH"],
  RADIATOR: ["ENGINE RADIATOR", "AC CONDENSER", "HEATER CORE"],
  COMPRESSOR: ["AC COMPRESSOR", "AIR SUSPENSION COMPRESSOR"],
  FAN: ["ENGINE RADIATOR FAN", "AC CONDENSER FAN"]
};
var WHICH_OF = [
  { words: ["ENGINE", "GASKET"], of: WHICH.GASKET },
  { words: ["DRIVE", "SHAFT"], of: ["CV AXLE SHAFT", "PROPELLER SHAFT"] },
  { words: ["GEAR", "OIL"], of: ["AUTOMATIC GEARBOX OIL", "MANUAL GEARBOX OIL", "FRONT DIFFERENTIAL OIL", "REAR DIFFERENTIAL OIL", "TRANSFER CASE OIL"] },
  { words: ["DIFFERENTIAL", "OIL"], of: ["FRONT DIFFERENTIAL OIL", "REAR DIFFERENTIAL OIL"] },
  { words: ["RADIATOR", "HOSE"], of: ["UPPER RADIATOR HOSE", "LOWER RADIATOR HOSE"] }
];
var KIND = [
  { words: ["MAIN", "SEAL"], ask: ["sealEnd"] },
  { words: ["CRANK", "SEAL"], ask: ["sealEnd"] },
  { words: ["CRANK", "OIL", "SEAL"], ask: ["sealEnd"] },
  { words: ["BRAKE", "PAD"], ask: ["end", "wear"] },
  { words: ["BRAKE", "PAD", "SENSOR"], ask: ["end"] },
  { words: ["BRAKE", "DISC"], ask: ["end"] },
  { words: ["BRAKE", "CALIPER"], ask: ["end", "side"] },
  { words: ["CALIPER"], ask: ["end", "side"] },
  { words: ["BRAKE", "HOSE"], ask: ["end", "side"] },
  { words: ["SHOCK"], ask: ["end", "side"] },
  { words: ["SHOCK", "MOUNT"], ask: ["end", "side"] },
  { words: ["SHOCK", "BOOT"], ask: ["end"] },
  { words: ["COIL", "SPRING"], ask: ["end", "side"] },
  { words: ["CONTROL", "ARM"], ask: ["end", "side", "level"] },
  { words: ["SUSPENSION", "ARM"], ask: ["end", "side", "level"] },
  { words: ["CONTROL", "ARM", "BUSH"], ask: ["end", "level"] },
  { words: ["BALL", "JOINT"], ask: ["side", "level"] },
  { words: ["TIE", "ROD"], ask: ["side", "depth"] },
  { words: ["TIE", "ROD", "END"], ask: ["side"] },
  { words: ["STABILIZER", "LINK"], ask: ["end", "side"] },
  { words: ["STABILIZER", "BUSH"], ask: ["end"] },
  { words: ["WHEEL", "BEARING"], ask: ["end", "side"] },
  { words: ["WHEEL", "HUB"], ask: ["end", "side"] },
  { words: ["WHEEL", "HUB", "BEARING"], ask: ["end", "side"] },
  { words: ["WHEEL", "HUB", "SEAL"], ask: ["end", "side"] },
  { words: ["ABS", "SENSOR"], ask: ["end", "side"] },
  { words: ["OXYGEN", "SENSOR"], ask: ["cat"] },
  { words: ["PARKING", "SENSOR"], ask: ["end"] },
  { words: ["CV", "SHAFT"], ask: ["end", "side"] },
  { words: ["CV", "JOINT"], ask: ["side", "depth"] },
  { words: ["CV", "BOOT"], ask: ["side", "depth"] },
  { words: ["HEADLIGHT"], ask: ["side", "lamp"] },
  { words: ["TAILLIGHT"], ask: ["side"] },
  { words: ["FOG", "LIGHT"], ask: ["side"] },
  { words: ["MIRROR"], ask: ["side"] },
  { words: ["FENDER"], ask: ["side"] },
  { words: ["DOOR", "HANDLE"], ask: ["end", "side", "depth"] },
  { words: ["DOOR", "LOCK"], ask: ["end", "side"] },
  { words: ["WINDOW", "REGULATOR"], ask: ["end", "side"] },
  { words: ["WINDOW", "MOTOR"], ask: ["end", "side"] },
  { words: ["BUMPER"], ask: ["end"] },
  { words: ["WINDSHIELD"], ask: [] },
  { words: ["ENGINE", "MOUNT"], ask: ["side"] },
  { words: ["RADIATOR", "FAN"], ask: ["motor"] },
  { words: ["GEAR", "OIL"], ask: ["litres", "grade"] },
  { words: ["DIFFERENTIAL", "OIL"], ask: ["litres", "grade"] },
  { words: ["ENGINE", "OIL"], ask: ["litres", "grade"] },
  { words: ["TIRE"], ask: ["size"] }
];
var MOUNT = { ...ASK.side, k: "side", label: "Which one exactly?", options: [o("LEFT"), o("RIGHT"), o("FRONT"), o("REAR"), o("BOTH SIDES", void 0, "both")] };
var SPOT_OF = { end: ["FRONT", "REAR"], sealEnd: ["FRONT", "REAR"], side: ["LEFT", "RIGHT"], level: ["UPPER", "LOWER"], depth: ["INNER", "OUTER"] };
function guideQuestions(spec) {
  const w = wordsOf(spec.name, true);
  const by = "rules";
  if (!w.what.length) return { known: false, questions: [] };
  const which = (of) => ({ k: "which", label: "Which one exactly?", kind: "pick", role: "which", need: true, options: of.map((x) => o(x)), by });
  if (w.what.length === 1 && WHICH[w.what[0]]) {
    const own = WHICH[w.what[0]];
    return { known: true, questions: [which(own)] };
  }
  const exact = WHICH_OF.find((x) => x.words.length === w.what.length && x.words.every((y) => w.what.includes(y)));
  if (exact) {
    const fits = exact.of.filter((x) => {
      const s = wordsOf(x).spots;
      return !s.length || !w.spots.length || s.some((y) => w.spots.includes(y));
    });
    if (fits.length > 1) return { known: true, questions: [which(fits)] };
  }
  const kinds = KIND.filter((k) => k.words.every((x) => w.what.includes(x))).sort((a, b) => b.words.length - a.words.length);
  const kind = kinds[0];
  if (!kind) return { known: false, questions: [] };
  const mount = kind.words.join(" ") === "ENGINE MOUNT";
  const questions = [];
  for (const k of kind.ask) {
    const spots = SPOT_OF[k];
    if (spots && w.spots.some((s) => spots.includes(s) || mount && ["FRONT", "REAR"].includes(s))) continue;
    if (k === "side" && spec.qty >= 2) continue;
    if (k === "end" && spec.qty >= 4) continue;
    const q = mount && k === "side" ? MOUNT : ASK[k];
    const opts = q.options ?? [];
    if (q.role === "spec" && opts.some((x) => x.label.split(" ").every((y) => spec.name.toUpperCase().split(/[^A-Z0-9]+/).includes(y)) && x.v !== "no" && x.v !== "yes")) continue;
    if (spec.attrs?.[q.k]) continue;
    questions.push({ ...q, options: q.options?.map((x) => ({ ...x })), by });
  }
  return { known: true, questions: questions.filter((q) => !(q.k === "size" && /\d{3}|\d+\s*(AH|R\d\d)/i.test(spec.name))) };
}
var LIMIT = { questions: 6, options: 10, label: 80, option: 60, text: 120 };
var cut2 = (s, n) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
var slug = (s) => cut2(s, 32).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
var KINDS = /* @__PURE__ */ new Set(["pick", "number", "text"]);
var ROLES = /* @__PURE__ */ new Set(["spot", "which", "spec", "qty"]);
function forbiddenWord(s) {
  if (/%|\b(AED|DHS?|USD|price|cost)\b/i.test(s)) return true;
  return s.split(/\s+/).some((w) => {
    const bare = w.replace(/[^A-Za-z0-9]/g, "");
    return bare.length >= 7 && /\d{4,}/.test(bare) && looksLikePn(w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ""));
  });
}
function cleanQuestions(raw, by) {
  const out = [];
  for (const x of (Array.isArray(raw) ? raw : []).slice(0, 20)) {
    if (!x || typeof x !== "object") continue;
    const r = x;
    const label = cut2(r.label, LIMIT.label);
    const kind = String(r.kind ?? "");
    const role = String(r.role ?? "spec");
    if (label.length < 3 || !KINDS.has(kind) || !ROLES.has(role) || forbiddenWord(label)) continue;
    const k = slug(r.k) || slug(label);
    if (!k || out.some((q) => q.k === k)) continue;
    let options;
    if (kind === "pick") {
      options = [];
      for (const c of (Array.isArray(r.options) ? r.options : []).slice(0, LIMIT.options)) {
        const p = typeof c === "string" ? { label: c } : c ?? {};
        const name = cut2(p.label, LIMIT.option).toUpperCase();
        if (!name || forbiddenWord(name) || options.some((y) => y.label === name)) continue;
        const where = cut2(p.where, LIMIT.label);
        options.push({ v: slug(p.v) || slug(name), label: name, ...where && !forbiddenWord(where) ? { where } : {} });
      }
      options = options.filter((y) => !/^(NONE|OTHER|NOT SURE|UNKNOWN|I DON.?T KNOW)\b/.test(y.label));
      const seen = /* @__PURE__ */ new Set();
      options = options.filter((y) => y.v && !seen.has(y.v) && seen.add(y.v));
      if (options.length < 2) continue;
    }
    const num = (v) => Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : void 0;
    const min = num(r.min);
    const max = num(r.max);
    const unit = cut2(r.unit, 12);
    const why = cut2(r.why, LIMIT.label);
    out.push({
      k,
      label,
      kind,
      role: kind === "pick" || role === "qty" ? role : "spec",
      need: r.need !== false,
      ...options ? { options } : {},
      ...kind === "number" && unit ? { unit } : {},
      ...kind === "number" && min !== void 0 ? { min } : {},
      ...kind === "number" && max !== void 0 && (min === void 0 || max >= min) ? { max } : {},
      ...why && !forbiddenWord(why) ? { why } : {},
      by
    });
    if (out.length === LIMIT.questions) break;
  }
  return out;
}
function joinQuestions(own, more, spec) {
  const spots = wordsOf(spec.name).spots;
  const words = (q) => (q.options ?? []).flatMap((x) => wordsOf(x.label).spots);
  const out = [...own];
  for (const q of more) {
    if (out.some((x) => x.k === q.k) || spec.attrs?.[q.k]) continue;
    if (out.length && own.some((x) => x.role === "which")) continue;
    const mine = words(q);
    if (q.role === "spot" && mine.length) {
      if (out.some((x) => words(x).some((s) => mine.includes(s)))) continue;
      if (q.options.every((x) => wordsOf(x.label).spots.length) && spots.some((s) => mine.includes(s))) continue;
    }
    if (q.role === "which" && out.some((x) => x.role === "which")) continue;
    out.push(q);
  }
  return out.slice(0, LIMIT.questions);
}
function cleanAnswer(q, raw) {
  const r = raw && typeof raw === "object" ? raw : { v: raw };
  if (q.kind === "pick") {
    const hit = q.options?.find((x) => x.v === String(r.v ?? ""));
    return hit ? { v: hit.v, label: hit.label } : void 0;
  }
  if (q.kind === "number") {
    const text2 = String(r.v ?? "").trim().replace(",", ".");
    const n = Number(text2);
    if (!text2 || !Number.isFinite(n) || n < (q.min ?? 0) || n > (q.max ?? 1e5)) return void 0;
    return { v: String(n), label: q.unit ? `${n} ${q.unit}` : String(n) };
  }
  const text = cut2(r.v, LIMIT.text);
  return text ? { v: text, label: text } : void 0;
}
function completeness(questions, answers, checked) {
  if (!checked) return void 0;
  const need = questions.filter((q) => q.need).map((q) => q.k);
  const said = Object.keys(answers).filter((k) => !need.includes(k)).length;
  const total = 2 + need.length + said;
  const done = 2 + said + need.filter((k) => k in answers).length;
  return { done, total, pct: Math.floor(100 * done / total) };
}

// src/domain/parts/types.ts
var PART_LANGS = ["en", "ru", "hi", "ur", "ar"];
var WRONG_CODES = ["other_part", "wrong_side", "not_fit", "box_differs", "modified", "damaged", "incomplete", "other"];

// src/domain/parts/state.ts
var PartError = class extends Error {
  constructor(code, status = 409) {
    super(code);
    this.code = code;
    this.status = status;
  }
};
var short = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
function applyEvent(p, e) {
  const d = e.d ?? {};
  if (!p) {
    if (e.t !== "requested" || !d.spec) return void 0;
    return {
      id: e.part,
      orderId: e.job,
      first: { text: d.text || d.spec.name, at: e.at, by: e.who, src: d.src ?? "line", ...d.lang ? { lang: d.lang } : {}, ...d.english ? { english: d.english } : {}, ...d.media?.[0] ? { voice: d.media[0] } : {} },
      ...d.legacy ? { legacy: true } : {},
      versions: [{ n: 1, spec: d.spec, at: e.at, by: e.who, event: e.id, changed: [] }],
      ver: 1,
      spec: d.spec,
      ...d.mark ? { line: d.mark } : {},
      lineVer: d.mark ? 1 : 0,
      questions: [],
      answers: {},
      confs: [],
      orders: [],
      buy: "none",
      gots: [],
      gotBefore: 0,
      superseded: [],
      proofs: [],
      events: [e]
    };
  }
  const n = { ...p, events: [...p.events, e] };
  const mine = { at: e.at, by: e.who, event: e.id };
  switch (e.t) {
    case "version":
      n.ver = e.ver;
      n.spec = d.spec;
      n.versions = [...p.versions, { n: e.ver, spec: d.spec, ...mine, changed: d.changed ?? [], ...d.why ? { why: d.why } : {} }];
      if (d.mark) n.line = d.mark;
      if (!d.behind && n.line !== void 0 && (d.mark || n.line === lineMark(d.spec))) n.lineVer = e.ver;
      n.questions = [];
      n.checkedBy = void 0;
      n.checkNote = void 0;
      n.answers = Object.fromEntries(Object.entries(p.answers).filter(([k]) => d.spec.attrs?.[k]));
      n.correction = void 0;
      n.refusal = void 0;
      if (p.buy === "returned") n.buy = "none";
      break;
    case "number":
      n.spec = { ...p.spec, ...d.pn ? { pn: d.pn } : {}, ...d.vin ? { car: { ...p.spec.car, vin: d.vin } } : {} };
      if (d.mark) n.line = d.mark;
      if (!d.behind) n.lineVer = p.ver;
      break;
    case "line":
      n.line = d.mark;
      if (!d.behind) n.lineVer = p.ver;
      break;
    case "checked":
      n.questions = d.questions ?? [];
      n.checkedBy = d.by;
      n.checkNote = d.note;
      break;
    case "asked":
      n.asked = { ...mine, ver: e.ver, ...d.to ? { to: d.to } : {} };
      n.correction = void 0;
      break;
    case "answered":
      n.answers = { ...p.answers, ...d.answers };
      n.questions = p.questions.filter((q) => !d.answers?.[q.k]);
      break;
    case "confirmed": {
      const conf = { ver: e.ver, ...mine, how: d.how ?? "button", spec: d.spec ?? p.spec };
      n.conf = conf;
      n.confs = [...p.confs, conf];
      n.refusal = void 0;
      n.correction = void 0;
      break;
    }
    case "corrected":
      n.correction = { ...mine, ver: e.ver, ...d.note ? { note: d.note } : {}, media: d.media ?? [] };
      n.conf = void 0;
      break;
    case "rejected":
      n.refusal = { ...mine, ver: e.ver, ...d.code ? { code: d.code } : {}, ...d.reason ? { reason: d.reason } : {} };
      n.conf = void 0;
      break;
    case "oem":
      n.oem = { ok: d.ok !== false, ...mine, pn: d.pn, ...d.source ? { source: d.source } : {}, ...d.note ? { note: d.note } : {} };
      break;
    case "fitment":
      n.fit = { ok: d.ok !== false, ...mine, pn: d.pn, vin: d.vin, ...d.source ? { source: d.source } : {}, ...d.note ? { note: d.note } : {} };
      break;
    case "override":
      n.override = { ...mine, ver: e.ver, reason: d.reason ?? "" };
      break;
    case "ordered":
      n.orders = [
        ...p.orders,
        { ...mine, ver: e.ver, name: d.name ?? p.spec.name, qty: d.qty ?? p.spec.qty, ...d.pn ? { pn: d.pn } : {}, ...d.kind ? { kind: d.kind } : {}, ...d.shop ? { shop: d.shop } : {}, ...d.unconfirmed?.length ? { unconfirmed: d.unconfirmed } : {}, src: d.src === "line" ? "line" : "manager" }
      ];
      n.buy = "ordered";
      n.gotBefore = p.gots.length;
      n.check = void 0;
      n.installed = void 0;
      n.returned = void 0;
      break;
    case "order_off":
      n.orders = p.orders.map((o2, i) => i === p.orders.length - 1 ? { ...o2, off: true } : o2);
      n.buy = "none";
      break;
    case "got_off":
      n.gotBefore = p.gots.length;
      n.buy = lastOrder(p) ? "ordered" : "none";
      n.check = void 0;
      break;
    case "received":
      n.gots = [
        ...p.gots,
        { ...mine, src: d.src === "line" ? "line" : "manager", media: d.media ?? [], ...d.name ? { name: d.name } : {}, ...d.pn ? { pn: d.pn } : {}, ...d.boxPn ? { boxPn: d.boxPn } : {}, ...d.partPn ? { partPn: d.partPn } : {}, ...d.packed ? { packed: d.packed } : {}, ...d.note ? { note: d.note } : {} }
      ];
      n.buy = "received";
      n.check = void 0;
      break;
    case "superseded":
      n.superseded = [...p.superseded, { from: d.was ?? "", to: d.pn ?? "", ...d.source ? { source: d.source } : {}, event: e.id }];
      break;
    case "gotcheck":
      n.check = { ok: d.ok === true, ...mine, ...d.code ? { code: d.code } : {}, ...d.note ? { note: d.note } : {}, media: d.media ?? [] };
      break;
    case "installed":
      n.installed = mine;
      break;
    case "returned":
      n.buy = "returned";
      n.returned = { ...mine, ...d.reason ? { reason: d.reason } : {} };
      break;
    case "removed":
      n.off = "removed";
      break;
    case "cancelled":
      n.off = "cancelled";
      break;
    case "restored":
      n.off = void 0;
      break;
    case "dispute_opened":
      n.dispute = { open: true, ...mine, ...d.note ? { note: d.note } : {} };
      break;
    case "dispute_closed":
      n.dispute = {
        ...p.dispute ?? mine,
        open: false,
        closed: { ...mine, causes: d.causes ?? [], ...d.note ? { note: d.note } : {}, ...d.lossFils !== void 0 ? { lossFils: d.lossFils } : {}, ...d.minutes !== void 0 ? { minutes: d.minutes } : {} }
      };
      break;
    default:
      break;
  }
  if (d.media?.length && e.t !== "requested") {
    const kind = d.evidence ?? (e.t === "received" ? "part" : e.t === "gotcheck" ? "compare" : "old");
    n.proofs = [
      ...p.proofs,
      ...d.media.map((media) => ({ media, kind, ...mine, ver: e.ver, ...d.of ? { of: d.of } : {}, ...d.note ? { note: d.note } : {}, ...d.q ? { q: d.q } : {}, ...d.v ? { v: d.v } : {}, ...d.spots?.length ? { spots: d.spots } : {} }))
    ];
  }
  return n;
}
function foldPart(events) {
  let p;
  for (const e of events) p = applyEvent(p, e);
  return p;
}
var openNeeds = (p) => p.questions.filter((q) => q.need && !p.answers[q.k]);
var validConf = (p) => p.conf && p.conf.ver === p.ver ? p.conf : void 0;
var drifted = (p) => !p.off && p.lineVer !== p.ver;
function oemSeal(p) {
  const pn = pnKey(p.spec.pn);
  if (!pn) return "none";
  return p.oem && pnKey(p.oem.pn) === pn ? p.oem.ok ? "ok" : "bad" : "open";
}
function vinSeal(p) {
  const vin = vinKey(p.spec.car.vin);
  if (!pnKey(p.spec.pn) || !vin) return "none";
  return p.fit && vinKey(p.fit.vin) === vin && pnKey(p.fit.pn) === pnKey(p.spec.pn) ? p.fit.ok ? "ok" : "bad" : "open";
}
var lastOrder = (p) => p.orders.filter((o2) => !o2.off).pop();
function lastGot(p) {
  const now = p.gots.slice(p.gotBefore);
  if (!now.length) return void 0;
  return now.reduce((a, b) => ({ ...a, ...b, media: [...a.media, ...b.media] }));
}
var gotPn = (g) => g?.partPn || g?.pn || g?.boxPn;
function supersededBy(p, a, b) {
  const x = pnKey(a);
  const y = pnKey(b);
  return p.superseded.some((s) => pnKey(s.from) === x && pnKey(s.to) === y || pnKey(s.from) === y && pnKey(s.to) === x);
}
var notSuperseded = (p, diffs) => diffs.filter((x) => !(x.field === "pn" && supersededBy(p, x.a, x.b)));
function orderDiff(p) {
  const o2 = lastOrder(p);
  if (!o2) return [];
  const before = p.confs.filter((c) => c.at <= o2.at);
  const conf = before[before.length - 1];
  if (!conf) return [];
  return notSuperseded(p, specDiff({ ...conf.spec, car: void 0 }, { name: o2.name, qty: o2.qty, pn: o2.pn }));
}
function gotDiff(p) {
  const g = lastGot(p);
  if (!g) return [];
  const o2 = lastOrder(p);
  const base = o2 ? { name: o2.name, pn: o2.pn } : { name: p.spec.name, pn: p.spec.pn };
  const out = notSuperseded(p, specDiff(base, { ...g.name ? { name: g.name } : {}, pn: gotPn(g) }));
  if (g.boxPn && g.partPn && pnKey(g.boxPn) !== pnKey(g.partPn) && !supersededBy(p, g.boxPn, g.partPn) && !out.some((x) => x.field === "pn")) out.push({ field: "pn", a: g.boxPn, b: g.partPn });
  return out;
}
function issuesOf(p) {
  if (p.off || p.buy === "returned") return [];
  const out = [];
  const o2 = p.buy === "none" ? void 0 : lastOrder(p);
  const got = p.buy === "received" ? lastGot(p) : void 0;
  if (p.check && !p.check.ok) out.push("wrong");
  if (got && !p.check?.ok && gotDiff(p).length) out.push("got_differs");
  if (got?.packed === "other" && !p.check?.ok) out.push("box_differs");
  if (o2 && !p.installed && notSuperseded(p, specDiff({ name: p.spec.name, qty: p.spec.qty, pn: p.spec.pn }, { name: o2.name, qty: o2.qty, pn: o2.pn })).length) out.push(o2.ver < p.ver ? "changed_after_order" : "order_differs");
  else if (o2 && !p.check?.ok && orderDiff(p).length) out.push("order_differs");
  if (o2?.unconfirmed?.length && !p.check?.ok) out.push("unconfirmed_order");
  if (oemSeal(p) === "bad") out.push("oem_bad");
  if (vinSeal(p) === "bad") out.push("vin_bad");
  if (p.refusal && p.refusal.ver === p.ver) out.push("rejected");
  if (p.correction && p.correction.ver === p.ver) out.push("correction");
  if (drifted(p) && !untouched(p)) out.push("drift");
  if (!o2 && p.confs.length && !validConf(p) && !out.length) out.push("again");
  return out;
}
var untouched = (p) => !!p.legacy && !p.asked && !p.confs.length && !p.correction && !p.refusal && !p.override;
function overrideOf(p) {
  const o2 = p.override;
  if (!o2 || o2.ver !== p.ver) return void 0;
  const at = (id) => p.events.findIndex((e) => e.id === id);
  const said = [p.refusal, p.correction].filter((x) => x && x.ver === p.ver);
  return said.some((x) => at(x.event) > at(o2.event)) ? void 0 : o2;
}
function buyStops(p) {
  if (p.off) return ["off"];
  if (untouched(p)) return [];
  if (overrideOf(p)) return [];
  const out = [];
  if (p.refusal && p.refusal.ver === p.ver) out.push("rejected");
  else if (p.correction && p.correction.ver === p.ver) out.push("correction");
  else if (openNeeds(p).length) out.push("clarify");
  else if (!validConf(p)) out.push(p.confs.length ? "again" : "unconfirmed");
  if (drifted(p)) out.push("drift");
  const oem = oemSeal(p);
  if (oem === "bad") out.push("oem_bad");
  else if (oem === "open") out.push("oem");
  const vin = vinSeal(p);
  if (vin === "bad") out.push("vin_bad");
  else if (vin === "open") out.push("vin");
  return out;
}
function statusOf(p) {
  if (p.off) return "cancelled";
  if (p.buy === "returned") return "returned";
  if (p.check && !p.check.ok) return "wrong";
  if (p.installed) return "installed";
  if (p.buy === "received") return p.check?.ok ? "verified" : "received";
  if (p.buy === "ordered") return "ordered";
  if (untouched(p)) return "legacy";
  if (p.refusal && p.refusal.ver === p.ver) return "rejected";
  if (p.correction && p.correction.ver === p.ver) return "correction";
  if (openNeeds(p).length) return "clarify";
  if (validConf(p)) {
    if (!buyStops(p).length) return "ready";
    return oemSeal(p) === "ok" ? "oem" : "confirmed";
  }
  if (p.asked || p.confs.length) return "awaiting";
  return "draft";
}
var knownPct = (p) => completeness(p.questions, p.answers, !!p.checkedBy);
var Run = class {
  constructor(p, who) {
    this.p = p;
    this.who = who;
  }
  out = [];
  add(t, d, ver = this.p?.ver ?? 1) {
    const draft = { t, ver, d };
    this.out.push(draft);
    this.p = applyEvent(this.p, { id: `~${this.out.length}`, n: 0, at: "9999", part: this.p?.id ?? "", job: this.p?.orderId ?? "", ver, t, who: this.who, d });
    return this;
  }
  /** A new version, and what its name leaves unsaid. */
  version(spec, src, why, mark, more = {}) {
    const p = this.p;
    const changed = specChanges(p.spec, spec);
    this.add("version", { spec, changed, src, ...why ? { why } : {}, ...mark ? { mark } : {}, ...more }, p.ver + 1);
    return this.check();
  }
  check() {
    const p = this.p;
    const g = guideQuestions(p.spec);
    if (g.known && !(p.checkedBy && !g.questions.length && !p.questions.length)) this.add("checked", { questions: g.questions, by: "rules" });
    return this;
  }
};
var lineMark = (s) => [specMark({ name: s.name, qty: s.qty, car: { id: s.car.id } }), markOf(pnKey(s.pn)), markOf(vinKey(s.car.vin))].join(".");
function decideLine(p, line, who) {
  const run = new Run(p, who);
  if (line.gone) {
    if (p && !p.off && p.line !== void 0) run.add(line.gone, {});
    return run.out;
  }
  const seen = cleanSpec({ name: line.names[0] ?? "", qty: line.qty, unit: line.unit, pn: line.pn, car: line.car });
  if (!seen) return [];
  const mark = lineMark(seen);
  if (!p) {
    run.add("requested", { spec: seen, text: seen.name, src: "line", mark, ...line.legacy ? { legacy: true } : {} });
    if (!line.legacy) run.check();
  } else {
    if (p.off) run.add("restored", {});
    if (p.line !== mark) {
      const now = p.spec;
      const [what0, pn0, vin0] = (p.line ?? "").split(".");
      const [what1, pn1, vin1] = mark.split(".");
      const named = line.names.some((n) => sameName(n, now.name));
      if (what0 === what1) {
        const behind = drifted(p) ? { behind: true } : {};
        const next = { ...now, car: vin0 === vin1 ? now.car : { ...now.car, ...seen.car } };
        if (pn0 !== pn1) {
          if (seen.pn) next.pn = seen.pn;
          else delete next.pn;
        }
        if (sameCar(now.car, next.car) && samePnOrNew(now.pn, next.pn)) {
          const pn = pnKey(now.pn) !== pnKey(next.pn) ? next.pn : void 0;
          const vin = vinKey(now.car.vin) !== vinKey(next.car.vin) ? next.car.vin : void 0;
          if (pn || vin) run.add("number", { ...pn ? { pn } : {}, ...vin ? { vin } : {}, mark, ...behind });
          else run.add("line", { mark, ...behind });
        } else run.version(next, "line", void 0, mark, behind);
      } else if (named && now.qty === seen.qty && sameCar(now.car, seen.car) && samePnOrNew(now.pn, seen.pn)) {
        const vin = !vinKey(now.car.vin) && vinKey(seen.car.vin) ? seen.car.vin : void 0;
        const pn = pnKey(now.pn) !== pnKey(seen.pn) ? seen.pn : void 0;
        if (pn || vin) run.add("number", { ...pn ? { pn } : {}, ...vin ? { vin } : {}, mark });
        else run.add("line", { mark });
      } else {
        const same = wordsOf(now.name).what.join(" ") === wordsOf(named ? now.name : seen.name).what.join(" ");
        const attrs = same && now.attrs ? Object.fromEntries(Object.entries(now.attrs).filter(([, v]) => !wordsOf(v).spots.length || wordsOf(v).spots.every((s) => wordsOf(seen.name).spots.includes(s)))) : void 0;
        run.version({ ...seen, ...attrs && Object.keys(attrs).length ? { attrs } : {} }, "line", void 0, mark);
      }
    }
  }
  const bought = line.bought ?? "none";
  if ((bought === "none" || bought === "ordered") && run.p.buy === "received" && !run.p.check && run.p.gots.slice(run.p.gotBefore).every((g) => g.src === "line")) run.add("got_off", {});
  if (bought === "none" && run.p.buy === "ordered" && lastOrder(run.p)?.src === "line") run.add("order_off", {});
  const q = run.p;
  if (line.stock) {
    if ((bought === "received" || bought === "installed") && (q.buy === "none" || q.buy === "returned")) run.add("received", { src: "line", stock: true });
  } else if ((bought === "ordered" || bought === "received" || bought === "installed") && (q.buy === "none" || q.buy === "returned" && bought === "ordered")) orderInto(run, { name: seen.name, qty: seen.qty, pn: seen.pn, kind: line.kind, shop: line.shop, src: "line" }, !!line.legacy && !p);
  if ((bought === "received" || bought === "installed") && run.p.buy === "ordered") run.add("received", { src: "line" });
  if (bought === "installed" && !run.p.installed && run.p.buy === "received") run.add("installed", {});
  if (bought === "returned" && run.p.buy !== "returned" && run.p.buy !== "none") run.add("returned", line.reason ? { reason: short(line.reason, 300) } : {});
  return run.out;
}
function orderInto(run, o2, quiet = false) {
  const p = run.p;
  const stops = quiet || untouched(p) ? [] : overrideOf(p) && !validConf(p) ? ["override"] : buyStops(p);
  run.add("ordered", { ...o2, ...stops.length ? { unconfirmed: stops } : {} });
}
function seenNow(p, ver, mark) {
  if (!p) throw new PartError("gone", 404);
  if (p.off) throw new PartError("off");
  if (Number(ver) !== p.ver || String(mark ?? "") !== specMark(p.spec)) throw new PartError("stale");
  return p;
}
function answerInto(run, raw, src) {
  const p = run.p;
  const answers = {};
  const asked = [...p.questions];
  for (const q of asked) {
    if (raw?.[q.k] === void 0) continue;
    const a = cleanAnswer(q, raw[q.k]);
    if (!a) throw new PartError("answer", 400);
    answers[q.k] = a;
  }
  if (!Object.keys(answers).length) return;
  const left = asked.filter((q) => !answers[q.k]);
  run.add("answered", { answers });
  let name = p.spec.name;
  let qty = p.spec.qty;
  const attrs = { ...p.spec.attrs };
  const which = asked.find((q) => q.role === "which" && answers[q.k]);
  if (which) name = nameWith(answers[which.k].label, wordsOf(p.spec.name).spots);
  for (const q of asked) {
    const a = answers[q.k];
    if (!a) continue;
    if (q.role === "spot") {
      const spots = a.v === "both" ? ["BOTH"] : wordsOf(a.label).spots;
      name = nameWith(name, spots);
    }
    if (q.role === "qty") qty = Math.max(0.1, Number(a.v) || qty);
    attrs[q.k] = a.label;
  }
  const was = p.spec;
  const spec = cleanSpec({ ...was, name, qty, attrs });
  if (which || !sameName(was.name, name) && was.pn) delete spec.pn;
  run.add("version", { spec, changed: specChanges(was, spec), src }, p.ver + 1);
  const g = guideQuestions(spec);
  const rest = which ? [] : left.filter((q) => !spec.attrs?.[q.k]);
  run.add("checked", { questions: joinQuestions(rest, g.questions, spec), by: g.known ? "rules" : p.checkedBy ?? "manager" });
}
function confirmInto(run, how) {
  const p = run.p;
  run.add("confirmed", { how, spec: p.spec, sum: specMark(p.spec), statement: STATEMENT });
}
var STATEMENT = "I confirm that this is the part required for the repair of this vehicle.";
function decideMechanic(p0, c, who) {
  if (who.kind !== "mechanic" || !who.id) throw new PartError("who", 403);
  if (!p0) throw new PartError("gone", 404);
  const run = new Run(p0, who);
  switch (c.do) {
    case "answer":
    case "confirm": {
      const p = seenNow(p0, c.ver, c.mark);
      answerInto(run, c.answers, "mechanic");
      if (c.do === "answer") {
        if (!run.out.length) throw new PartError("answer", 400);
        break;
      }
      if (openNeeds(run.p).length) {
        if (!run.out.length) throw new PartError("clarify");
        break;
      }
      if (!run.out.length && validConf(p)) break;
      confirmInto(run, c.how === "all" ? "all" : run.out.length ? "answer" : "button");
      break;
    }
    case "correct": {
      const p = seenNow(p0, c.ver, c.mark);
      const note = short(c.note, 1e3);
      const media = mediaOf(c.media);
      const spots = (c.spots ?? []).filter((s) => ["FRONT", "REAR", "LEFT", "RIGHT", "UPPER", "LOWER", "INNER", "OUTER", "BOTH"].includes(s));
      let name = short(c.name, 120).toUpperCase() || p.spec.name;
      if (spots.length) {
        const bare = name.split(/\s+/).filter((w) => !wordsOf(w).spots.length && !(w === "AND" && wordsOf(name).spots.length)).join(" ");
        name = nameWith(bare || name, spots);
      }
      const spec = cleanSpec({ ...p.spec, name, qty: c.qty ?? p.spec.qty });
      const changed = specChanges(p.spec, spec);
      if (!changed.length && !note && !media.length) throw new PartError("empty", 400);
      run.add("corrected", { ...note ? { note } : {}, ...media.length ? { media, evidence: "old" } : {} });
      if (changed.length) {
        if (changed.includes("name")) {
          delete spec.pn;
          const keep = Object.entries(spec.attrs ?? {}).filter(([, v]) => !wordsOf(v).spots.length && wordsOf(p.spec.name).what.join() === wordsOf(name).what.join());
          if (keep.length) spec.attrs = Object.fromEntries(keep);
          else delete spec.attrs;
        }
        run.version(spec, "mechanic", note || void 0);
        if (!openNeeds(run.p).length) confirmInto(run, "correction");
      }
      break;
    }
    case "reject": {
      seenNow(p0, c.ver, c.mark);
      const reason = short(c.reason, 1e3);
      const code = short(c.code, 24);
      if (!reason && !code) throw new PartError("reason", 400);
      run.add("rejected", { ...code ? { code } : {}, ...reason ? { reason } : {} });
      break;
    }
    case "gotcheck": {
      if (p0.buy !== "received") throw new PartError("not_received");
      if (p0.installed) throw new PartError("installed");
      const code = WRONG_CODES.includes(c.code) ? c.code : void 0;
      const note = short(c.note, 1e3);
      if (!c.ok && !code && !note) throw new PartError("reason", 400);
      const media = mediaOf(c.media);
      run.add("gotcheck", { ok: c.ok === true, ...!c.ok && code ? { code } : {}, ...note ? { note } : {}, ...media.length ? { media } : {} });
      break;
    }
    case "installed":
      if (p0.installed) break;
      if (p0.buy !== "received" || !p0.check?.ok) throw new PartError("not_checked");
      run.add("installed", {});
      break;
    default:
      throw new PartError("unknown", 400);
  }
  return run.out;
}
var mediaOf = (m) => (Array.isArray(m) ? m : []).map((x) => String(x)).filter((x) => /^[A-Za-z0-9_-]{3,80}$/.test(x)).slice(0, 12);
function decideAdd(c, car, who, ids) {
  const name = nameWith(short(c.name, 120).toUpperCase(), c.spots ?? []);
  const spec = cleanSpec({ name, qty: c.qty, car });
  if (!spec) throw new PartError("name", 400);
  const run = new Run(void 0, who);
  run.add("requested", {
    spec,
    text: short(c.text, 2e3) || spec.name,
    src: c.voice ? "voice" : "mechanic",
    ...c.lang ? { lang: short(c.lang, 16) } : {},
    ...c.english ? { english: short(c.english, 2e3) } : {},
    ...c.voice ? { media: [c.voice] } : {}
  });
  if (!run.p) throw new PartError("name", 400);
  run.p = { ...run.p, id: ids.part, orderId: ids.job };
  run.check();
  const media = mediaOf(c.media);
  const note = short(c.note, 1e3);
  if (media.length || note) run.add("evidence", { ...media.length ? { media, evidence: "old" } : {}, ...note ? { note } : {} });
  if (!openNeeds(run.p).length) confirmInto(run, c.voice ? "voice" : "added");
  return run.out;
}
var EVIDENCE = /* @__PURE__ */ new Set(["old", "place", "damage", "diagram", "catalogue", "sample", "marked", "box", "label", "part", "compare", "voice", "document"]);
var DISPUTE_CAUSES = ["A", "B", "C", "D", "E", "F", "G", "H"];
function decideManager(p, c, who) {
  if (who.kind === "mechanic") throw new PartError("who", 403);
  if (!p) throw new PartError("gone", 404);
  const run = new Run(p, who);
  const note = "note" in c ? short(c.note, 2e3) : "";
  switch (c.do) {
    case "ask":
      if (p.off) throw new PartError("off");
      if (!p.checkedBy) run.check();
      run.add("asked", { ...c.to ? { to: c.to } : {}, ...c.link ? { link: c.link } : {}, ...c.until ? { until: c.until } : {} });
      break;
    case "answer":
      if (Number(c.ver) !== p.ver) throw new PartError("stale");
      answerInto(run, c.answers, "manager");
      if (!run.out.length) throw new PartError("answer", 400);
      break;
    case "questions":
      if (validConf(p)) throw new PartError("confirmed");
      run.add("checked", { questions: cleanQuestions(c.questions, "manager"), by: "manager" });
      break;
    case "aiCheck": {
      if (Number(c.ver) !== p.ver || c.mark !== specMark(p.spec) || validConf(p) || p.off || p.checkedBy === "manager") break;
      const own = p.questions;
      const more = cleanQuestions(c.questions, "ai");
      const questions = joinQuestions(own, more, p.spec);
      if (questions.length === own.length && p.checkedBy) break;
      run.add("checked", { questions, by: "ai", ...note ? { note } : {} });
      break;
    }
    case "oem": {
      const pn = short(c.pn, 60);
      if (!pnKey(pn) || pnKey(pn) !== pnKey(p.spec.pn)) throw new PartError("stale");
      const media = mediaOf(c.media);
      run.add("oem", { ok: c.ok !== false, pn, ...c.source ? { source: short(c.source, 60) } : {}, ...note ? { note } : {}, ...media.length ? { media, evidence: "catalogue" } : {} });
      if (c.vin && p.spec.car.vin) run.add("fitment", { ok: c.ok !== false, pn, vin: p.spec.car.vin, ...c.source ? { source: short(c.source, 60) } : {}, ...note ? { note } : {} });
      break;
    }
    case "override": {
      const reason = short(c.reason, 500);
      if (reason.length < 3) throw new PartError("reason", 400);
      if (p.off) throw new PartError("off");
      run.add("override", { reason, unconfirmed: buyStops(p) });
      break;
    }
    case "order":
      if (p.buy === "ordered") break;
      orderInto(run, { name: short(c.name, 120).toUpperCase() || p.spec.name, qty: Number(c.qty) > 0 ? Number(c.qty) : p.spec.qty, ...c.pn || p.spec.pn ? { pn: short(c.pn, 60) || p.spec.pn } : {}, ...c.kind ? { kind: short(c.kind, 60) } : {}, ...c.shop ? { shop: c.shop } : {}, ...note ? { note } : {} });
      break;
    case "receive": {
      if (p.installed) throw new PartError("installed");
      const media = mediaOf(c.media);
      const box = short(c.boxPn, 60);
      const own = short(c.partPn, 60);
      run.add("received", {
        src: "manager",
        ...c.name ? { name: short(c.name, 120).toUpperCase() } : {},
        ...own || box ? { pn: own || box } : {},
        ...box ? { boxPn: box } : {},
        ...own ? { partPn: own } : {},
        ...c.packed ? { packed: c.packed } : {},
        ...note ? { note } : {}
      });
      const byKind = /* @__PURE__ */ new Map();
      for (const m of media) {
        const kind = c.kinds?.[m] && EVIDENCE.has(c.kinds[m]) ? c.kinds[m] : "part";
        byKind.set(kind, [...byKind.get(kind) ?? [], m]);
      }
      for (const [evidence, list] of byKind) run.add("evidence", { media: list, evidence });
      break;
    }
    case "supersede":
      if (!pnKey(c.from) || !pnKey(c.to) || pnKey(c.from) === pnKey(c.to) || short(c.source, 200).length < 2) throw new PartError("source", 400);
      run.add("superseded", { was: short(c.from, 60), pn: short(c.to, 60), source: short(c.source, 200) });
      break;
    case "return":
      if (p.buy === "none" || p.buy === "returned") throw new PartError("not_received");
      run.add("returned", c.reason ? { reason: short(c.reason, 300) } : {});
      break;
    case "proof": {
      const media = mediaOf(c.media);
      if (!media.length) throw new PartError("empty", 400);
      const spots = (c.spots ?? []).slice(0, 20).map((s) => ({ x: Math.min(1, Math.max(0, Number(s.x) || 0)), y: Math.min(1, Math.max(0, Number(s.y) || 0)), label: short(s.label, 40).toUpperCase() })).filter((s) => s.label);
      run.add("evidence", { media, evidence: c.kind && EVIDENCE.has(c.kind) ? c.kind : "old", ...note ? { note } : {}, ...c.of ? { of: short(c.of, 80) } : {}, ...c.q ? { q: short(c.q, 32) } : {}, ...c.v ? { v: short(c.v, 60) } : {}, ...spots.length ? { spots } : {} });
      break;
    }
    case "dispute":
      if (p.dispute?.open) break;
      run.add("dispute_opened", note ? { note } : {});
      break;
    case "disputeNote": {
      const media = mediaOf(c.media);
      if (!note && !media.length) throw new PartError("empty", 400);
      run.add("dispute_note", { ...note ? { note } : {}, ...media.length ? { media, evidence: "document" } : {} });
      break;
    }
    case "disputeClose": {
      if (!p.dispute?.open) throw new PartError("no_dispute");
      const causes = [...new Set((c.causes ?? []).filter((x) => DISPUTE_CAUSES.includes(x)))].sort();
      if (!causes.length) throw new PartError("cause", 400);
      const loss = Math.round(Number(c.lossFils) || 0);
      const minutes = Math.round(Number(c.minutes) || 0);
      run.add("dispute_closed", { causes, ...note ? { note } : {}, ...loss > 0 ? { lossFils: Math.min(loss, 1e8) } : {}, ...minutes > 0 ? { minutes: Math.min(minutes, 1e5) } : {} });
      break;
    }
    default:
      throw new PartError("unknown", 400);
  }
  return run.out;
}
var sealText = (e) => JSON.stringify([e.id, e.n, e.at, e.part, e.job, e.ver, e.t, e.who, e.d, e.prev ?? ""]);

// src/domain/parts/words.ts
var AT = { ru: 0, hi: 1, ur: 2, ar: 3 };
var PART_WORDS = {
  // places
  FRONT: ["ПЕРЕДНИЙ", "आगे", "اگلا", "أمامي"],
  REAR: ["ЗАДНИЙ", "पीछे", "پچھلا", "خلفي"],
  LEFT: ["ЛЕВЫЙ", "बायाँ", "بایاں", "يسار"],
  RIGHT: ["ПРАВЫЙ", "दायाँ", "دایاں", "يمين"],
  "BOTH SIDES": ["ОБЕ СТОРОНЫ", "दोनों तरफ", "دونوں طرف", "الجهتان"],
  UPPER: ["ВЕРХНИЙ", "ऊपर वाला", "اوپر والا", "علوي"],
  LOWER: ["НИЖНИЙ", "नीचे वाला", "نیچے والا", "سفلي"],
  INNER: ["ВНУТРЕННИЙ", "अंदर वाला", "اندرونی", "داخلي"],
  OUTER: ["НАРУЖНЫЙ", "बाहर वाला", "بیرونی", "خارجي"],
  "ONLY ONE ON THIS CAR": ["НА ЭТОЙ МАШИНЕ ОДИН", "इस गाड़ी में एक ही है", "اس گاڑی میں ایک ہی ہے", "واحد فقط في هذه السيارة"],
  "Timing side of the engine": ["Сторона ГРМ", "इंजन की टाइमिंग साइड", "انجن کی ٹائمنگ سائیڈ", "جهة التوقيت"],
  "Gearbox side of the engine": ["Сторона коробки", "इंजन की गियरबॉक्स साइड", "انجن کی گیئر باکس سائیڈ", "جهة علبة التروس"],
  "Driver’s side (left-hand drive)": ["Сторона водителя (руль слева)", "ड्राइवर की तरफ (बायाँ स्टीयरिंग)", "ڈرائیور کی طرف (بایاں اسٹیئرنگ)", "جهة السائق (المقود يسار)"],
  "Passenger’s side": ["Сторона пассажира", "यात्री की तरफ", "مسافر کی طرف", "جهة الراكب"],
  "At the wheel": ["У колеса", "पहिये की तरफ", "پہیے کی طرف", "عند العجلة"],
  "At the gearbox or rack": ["У коробки или рейки", "गियरबॉक्स या रैक की तरफ", "گیئر باکس یا ریک کی طرف", "عند علبة التروس أو الجريدة"],
  "Before the catalyst": ["До катализатора", "कैटेलिस्ट से पहले", "کیٹالسٹ سے پہلے", "قبل المحفز"],
  "After the catalyst": ["После катализатора", "कैटेलिस्ट के बाद", "کیٹالسٹ کے بعد", "بعد المحفز"],
  // questions
  "Front or rear?": ["Передний или задний?", "आगे वाला या पीछे वाला?", "اگلا یا پچھلا؟", "أمامي أم خلفي؟"],
  "Left or right?": ["Левый или правый?", "बायाँ या दायाँ?", "بایاں یا دایاں؟", "يسار أم يمين؟"],
  "Upper or lower?": ["Верхний или нижний?", "ऊपर वाला या नीचे वाला?", "اوپر والا یا نیچے والا؟", "علوي أم سفلي؟"],
  "Inner or outer?": ["Внутренний или наружный?", "अंदर वाला या बाहर वाला?", "اندرونی یا بیرونی؟", "داخلي أم خارجي؟"],
  "Which one exactly?": ["Какая именно деталь?", "ठीक कौन सा?", "بالکل کون سا؟", "أي قطعة بالضبط؟"],
  "Which lamp type?": ["Какой тип лампы?", "लैंप किस प्रकार का है?", "لیمپ کی قسم کون سی ہے؟", "ما نوع المصباح؟"],
  "How many litres?": ["Сколько литров?", "कितने लीटर?", "کتنے لیٹر؟", "كم لتراً؟"],
  "Which grade?": ["Какая вязкость?", "कौन सा ग्रेड?", "کون سا گریڈ؟", "ما درجة اللزوجة؟"],
  "What size?": ["Какой размер?", "क्या साइज़ है?", "کیا سائز ہے؟", "ما المقاس؟"],
  "With the wear sensor?": ["С датчиком износа?", "घिसाव सेंसर के साथ?", "گھسائی سینسر کے ساتھ؟", "مع حساس التآكل؟"],
  "The motor only or the whole assembly?": ["Только мотор или весь узел?", "सिर्फ मोटर या पूरा सेट?", "صرف موٹر یا پورا سیٹ؟", "المحرك فقط أم المجموعة كاملة؟"],
  "Which cylinder bank?": ["Какой ряд цилиндров?", "कौन सा सिलेंडर बैंक?", "کون سا سلنڈر بینک؟", "أي صف أسطوانات؟"],
  "Before or after the catalyst?": ["До или после катализатора?", "कैटेलिस्ट से पहले या बाद?", "کیٹالسٹ سے پہلے یا بعد؟", "قبل المحفز أم بعده؟"],
  "What exactly do you need?": ["Что именно нужно?", "आपको ठीक क्या चाहिए?", "آپ کو بالکل کیا چاہیے؟", "ما الذي تحتاجه بالضبط؟"],
  "BANK 1": ["РЯД 1", "बैंक 1", "بینک 1", "الصف 1"],
  "BANK 2": ["РЯД 2", "बैंक 2", "بینک 2", "الصف 2"],
  "BEFORE THE CATALYST": ["ДО КАТАЛИЗАТОРА", "कैटेलिस्ट से पहले", "کیٹالسٹ سے پہلے", "قبل المحفز"],
  "AFTER THE CATALYST": ["ПОСЛЕ КАТАЛИЗАТОРА", "कैटेलिस्ट के बाद", "کیٹالسٹ کے بعد", "بعد المحفز"],
  YES: ["ДА", "हाँ", "ہاں", "نعم"],
  NO: ["НЕТ", "नहीं", "نہیں", "لا"],
  HALOGEN: ["ГАЛОГЕН", "हैलोजन", "ہیلوجن", "هالوجين"],
  XENON: ["КСЕНОН", "ज़ेनॉन", "زینون", "زينون"],
  LED: ["СВЕТОДИОД", "एलईडी", "ایل ای ڈی", "ليد"],
  "MOTOR ONLY": ["ТОЛЬКО МОТОР", "सिर्फ मोटर", "صرف موٹر", "المحرك فقط"],
  "COMPLETE ASSEMBLY": ["УЗЕЛ В СБОРЕ", "पूरा सेट", "پورا سیٹ", "مجموعة كاملة"],
  // which bearing
  "WHEEL BEARING": ["ПОДШИПНИК СТУПИЦЫ", "व्हील बेयरिंग", "وہیل بیرنگ", "رولمان العجلة"],
  "GEARBOX BEARING": ["ПОДШИПНИК КОРОБКИ", "गियरबॉक्स बेयरिंग", "گیئر باکس بیرنگ", "رولمان علبة التروس"],
  "ALTERNATOR BEARING": ["ПОДШИПНИК ГЕНЕРАТОРА", "अल्टरनेटर बेयरिंग", "الٹرنیٹر بیرنگ", "رولمان الدينامو"],
  "AC COMPRESSOR BEARING": ["ПОДШИПНИК КОМПРЕССОРА КОНДИЦИОНЕРА", "एसी कंप्रेसर बेयरिंग", "اے سی کمپریسر بیرنگ", "رولمان كمبروسر المكيف"],
  "PROPELLER SHAFT CENTER BEARING": ["ПОДВЕСНОЙ ПОДШИПНИК КАРДАНА", "प्रोपेलर शाफ्ट सेंटर बेयरिंग", "پروپیلر شافٹ سینٹر بیرنگ", "رولمان عمود الكردان"],
  "CLUTCH RELEASE BEARING": ["ВЫЖИМНОЙ ПОДШИПНИК", "क्लच रिलीज़ बेयरिंग", "کلچ ریلیز بیرنگ", "رولمان الكلتش"],
  // sensors
  "ABS SENSOR": ["ДАТЧИК АБС", "एबीएस सेंसर", "اے بی ایس سینسر", "حساس ABS"],
  "OXYGEN SENSOR": ["ДАТЧИК КИСЛОРОДА", "ऑक्सीजन सेंसर", "آکسیجن سینسر", "حساس الأكسجين"],
  "CRANKSHAFT POSITION SENSOR": ["ДАТЧИК КОЛЕНВАЛА", "क्रैंकशाफ्ट सेंसर", "کرینک شافٹ سینسر", "حساس الكرنك"],
  "CAMSHAFT POSITION SENSOR": ["ДАТЧИК РАСПРЕДВАЛА", "कैमशाफ्ट सेंसर", "کیم شافٹ سینسر", "حساس الكامة"],
  "COOLANT TEMPERATURE SENSOR": ["ДАТЧИК ТЕМПЕРАТУРЫ ОЖ", "कूलेंट तापमान सेंसर", "کولنٹ درجہ حرارت سینسر", "حساس حرارة الماء"],
  "OIL PRESSURE SENSOR": ["ДАТЧИК ДАВЛЕНИЯ МАСЛА", "ऑयल प्रेशर सेंसर", "آئل پریشر سینسر", "حساس ضغط الزيت"],
  "KNOCK SENSOR": ["ДАТЧИК ДЕТОНАЦИИ", "नॉक सेंसर", "ناک سینسر", "حساس الطرق"],
  "AIR FLOW SENSOR": ["РАСХОДОМЕР ВОЗДУХА", "एयर फ्लो सेंसर", "ایئر فلو سینسر", "حساس الهواء"],
  "PARKING SENSOR": ["ПАРКТРОНИК", "पार्किंग सेंसर", "پارکنگ سینسر", "حساس الركن"],
  // seals, gaskets
  "CRANKSHAFT SEAL": ["САЛЬНИК КОЛЕНВАЛА", "क्रैंकशाफ्ट सील", "کرینک شافٹ سیل", "صوفة الكرنك"],
  "CAMSHAFT SEAL": ["САЛЬНИК РАСПРЕДВАЛА", "कैमशाफ्ट सील", "کیم شافٹ سیل", "صوفة الكامة"],
  "GEARBOX SHAFT SEAL": ["САЛЬНИК ПРИВОДА КОРОБКИ", "गियरबॉक्स शाफ्ट सील", "گیئر باکس شافٹ سیل", "صوفة علبة التروس"],
  "DIFFERENTIAL SEAL": ["САЛЬНИК РЕДУКТОРА", "डिफरेंशियल सील", "ڈفرینشل سیل", "صوفة الدفرنس"],
  "WHEEL HUB SEAL": ["САЛЬНИК СТУПИЦЫ", "व्हील हब सील", "وہیل ہب سیل", "صوفة العجلة"],
  "CYLINDER HEAD GASKET": ["ПРОКЛАДКА ГБЦ", "सिलेंडर हेड गैस्केट", "سلنڈر ہیڈ گیسکٹ", "وجه رأس المحرك"],
  "VALVE COVER GASKET": ["ПРОКЛАДКА КЛАПАННОЙ КРЫШКИ", "वाल्व कवर गैस्केट", "والو کور گیسکٹ", "وجه غطاء البلوف"],
  "OIL PAN GASKET": ["ПРОКЛАДКА ПОДДОНА", "ऑयल पैन गैस्केट", "آئل پین گیسکٹ", "وجه كارتير الزيت"],
  "INTAKE MANIFOLD GASKET": ["ПРОКЛАДКА ВПУСКА", "इनटेक मैनिफोल्ड गैस्केट", "انٹیک مینی فولڈ گیسکٹ", "وجه مجمع السحب"],
  "EXHAUST MANIFOLD GASKET": ["ПРОКЛАДКА ВЫПУСКА", "एग्जॉस्ट मैनिफोल्ड गैस्केट", "ایگزاسٹ مینی فولڈ گیسکٹ", "وجه مجمع العادم"],
  "FULL ENGINE GASKET SET": ["ПОЛНЫЙ КОМПЛЕКТ ПРОКЛАДОК", "पूरा इंजन गैस्केट सेट", "مکمل انجن گیسکٹ سیٹ", "طقم وجوه المحرك كامل"],
  // hoses, belts, pumps, valves
  "UPPER RADIATOR HOSE": ["ВЕРХНИЙ ПАТРУБОК РАДИАТОРА", "रेडिएटर का ऊपर वाला होज़", "ریڈی ایٹر کا اوپر والا ہوز", "خرطوم الرديتر العلوي"],
  "LOWER RADIATOR HOSE": ["НИЖНИЙ ПАТРУБОК РАДИАТОРА", "रेडिएटर का नीचे वाला होज़", "ریڈی ایٹر کا نیچے والا ہوز", "خرطوم الرديتر السفلي"],
  "HEATER HOSE": ["ШЛАНГ ПЕЧКИ", "हीटर होज़", "ہیٹر ہوز", "خرطوم الدفاية"],
  "BRAKE HOSE": ["ТОРМОЗНОЙ ШЛАНГ", "ब्रेक होज़", "بریک ہوز", "خرطوم الفرامل"],
  "POWER STEERING HOSE": ["ШЛАНГ ГУР", "पावर स्टीयरिंग होज़", "پاور اسٹیئرنگ ہوز", "خرطوم الباور"],
  "AC HOSE": ["ТРУБКА КОНДИЦИОНЕРА", "एसी होज़", "اے سی ہوز", "خرطوم المكيف"],
  "FUEL HOSE": ["ТОПЛИВНЫЙ ШЛАНГ", "फ्यूल होज़", "فیول ہوز", "خرطوم الوقود"],
  "TIMING BELT": ["РЕМЕНЬ ГРМ", "टाइमिंग बेल्ट", "ٹائمنگ بیلٹ", "سير التوقيت"],
  "SERPENTINE BELT": ["ПРИВОДНОЙ РЕМЕНЬ", "ड्राइव बेल्ट", "ڈرائیو بیلٹ", "سير المكينة"],
  "AC BELT": ["РЕМЕНЬ КОНДИЦИОНЕРА", "एसी बेल्ट", "اے سی بیلٹ", "سير المكيف"],
  "WATER PUMP": ["ПОМПА", "वॉटर पंप", "واٹر پمپ", "طرمبة الماء"],
  "FUEL PUMP": ["БЕНЗОНАСОС", "फ्यूल पंप", "فیول پمپ", "طرمبة البنزين"],
  "OIL PUMP": ["МАСЛЯНЫЙ НАСОС", "ऑयल पंप", "آئل پمپ", "طرمبة الزيت"],
  "POWER STEERING PUMP": ["НАСОС ГУР", "पावर स्टीयरिंग पंप", "پاور اسٹیئرنگ پمپ", "طرمبة الباور"],
  "WASHER PUMP": ["МОТОР ОМЫВАТЕЛЯ", "वॉशर पंप", "واشر پمپ", "طرمبة ماء المساحات"],
  "INTAKE VALVE": ["ВПУСКНОЙ КЛАПАН", "इनटेक वाल्व", "انٹیک والو", "بلف السحب"],
  "EXHAUST VALVE": ["ВЫПУСКНОЙ КЛАПАН", "एग्जॉस्ट वाल्व", "ایگزاسٹ والو", "بلف العادم"],
  "EGR VALVE": ["КЛАПАН EGR", "ईजीआर वाल्व", "ای جی آر والو", "بلف EGR"],
  "PCV VALVE": ["КЛАПАН ВКГ", "पीसीवी वाल्व", "پی سی وی والو", "بلف PCV"],
  "VVT SOLENOID VALVE": ["КЛАПАН ФАЗ (VVT)", "वीवीटी सोलेनॉइड वाल्व", "وی وی ٹی سولینائڈ والو", "بلف VVT"],
  "AC EXPANSION VALVE": ["КЛАПАН ТРВ КОНДИЦИОНЕРА", "एसी एक्सपेंशन वाल्व", "اے سی ایکسپینشن والو", "بلف تمدد المكيف"],
  // filters, motors, switches, lights
  "OIL FILTER": ["МАСЛЯНЫЙ ФИЛЬТР", "ऑयल फ़िल्टर", "آئل فلٹر", "فلتر الزيت"],
  "AIR FILTER": ["ВОЗДУШНЫЙ ФИЛЬТР", "एयर फ़िल्टर", "ایئر فلٹر", "فلتر الهواء"],
  "CABIN FILTER": ["САЛОННЫЙ ФИЛЬТР", "केबिन फ़िल्टर", "کیبن فلٹر", "فلتر المكيف"],
  "FUEL FILTER": ["ТОПЛИВНЫЙ ФИЛЬТР", "फ्यूल फ़िल्टर", "فیول فلٹر", "فلتر البنزين"],
  "GEARBOX FILTER": ["ФИЛЬТР КОРОБКИ", "गियरबॉक्स फ़िल्टर", "گیئر باکس فلٹر", "فلتر علبة التروس"],
  "STARTER MOTOR": ["СТАРТЕР", "स्टार्टर मोटर", "اسٹارٹر موٹر", "سلف"],
  "AC BLOWER MOTOR": ["МОТОР ПЕЧКИ И КОНДИЦИОНЕРА", "एसी ब्लोअर मोटर", "اے سی بلوئر موٹر", "مروحة المكيف الداخلية"],
  "RADIATOR FAN MOTOR": ["МОТОР ВЕНТИЛЯТОРА РАДИАТОРА", "रेडिएटर फैन मोटर", "ریڈی ایٹر فین موٹر", "محرك مروحة الرديتر"],
  "WINDOW MOTOR": ["МОТОР СТЕКЛОПОДЪЁМНИКА", "विंडो मोटर", "ونڈو موٹر", "محرك الزجاج"],
  "WIPER MOTOR": ["МОТОР ДВОРНИКОВ", "वाइपर मोटर", "وائپر موٹر", "محرك المساحات"],
  "WINDOW SWITCH": ["КНОПКА СТЕКЛОПОДЪЁМНИКА", "विंडो स्विच", "ونڈو سوئچ", "مفتاح الزجاج"],
  "BRAKE LIGHT SWITCH": ["ДАТЧИК СТОП-СИГНАЛА", "ब्रेक लाइट स्विच", "بریک لائٹ سوئچ", "مفتاح ضوء الفرامل"],
  "IGNITION SWITCH": ["ЗАМОК ЗАЖИГАНИЯ", "इग्निशन स्विच", "اگنیشن سوئچ", "مفتاح التشغيل"],
  HEADLIGHT: ["ФАРА", "हेडलाइट", "ہیڈ لائٹ", "الشمعة الأمامية"],
  TAILLIGHT: ["ЗАДНИЙ ФОНАРЬ", "टेललाइट", "ٹیل لائٹ", "الاسطب الخلفي"],
  "FOG LIGHT": ["ПРОТИВОТУМАНКА", "फॉग लाइट", "فوگ لائٹ", "كشاف الضباب"],
  // mounts, bushes, shafts, oils, fans, compressors
  "ENGINE MOUNT": ["ОПОРА ДВИГАТЕЛЯ", "इंजन माउंट", "انجن ماؤنٹ", "كرسي المكينة"],
  "GEARBOX MOUNT": ["ОПОРА КОРОБКИ", "गियरबॉक्स माउंट", "گیئر باکس ماؤنٹ", "كرسي علبة التروس"],
  "SHOCK ABSORBER MOUNT": ["ОПОРА АМОРТИЗАТОРА", "शॉक एब्जॉर्बर माउंट", "شاک ابزاربر ماؤنٹ", "كرسي المساعد"],
  "CONTROL ARM BUSH": ["САЙЛЕНТБЛОК РЫЧАГА", "कंट्रोल आर्म बुश", "کنٹرول آرم بش", "جلدة المقص"],
  "STABILIZER BUSH": ["ВТУЛКА СТАБИЛИЗАТОРА", "स्टेबलाइज़र बुश", "اسٹیبلائزر بش", "جلدة عمود التوازن"],
  "SUBFRAME BUSH": ["САЙЛЕНТБЛОК ПОДРАМНИКА", "सबफ्रेम बुश", "سب فریم بش", "جلدة الشاصي"],
  "CV AXLE SHAFT": ["ПРИВОД (ШРУС В СБОРЕ)", "सीवी एक्सल शाफ्ट", "سی وی ایکسل شافٹ", "عكس كامل"],
  "PROPELLER SHAFT": ["КАРДАННЫЙ ВАЛ", "प्रोपेलर शाफ्ट", "پروپیلر شافٹ", "عمود الكردان"],
  "AUTOMATIC GEARBOX OIL": ["МАСЛО АКПП", "ऑटोमैटिक गियरबॉक्स ऑयल", "آٹومیٹک گیئر باکس آئل", "زيت القير الأوتوماتيك"],
  "MANUAL GEARBOX OIL": ["МАСЛО МКПП", "मैनुअल गियरबॉक्स ऑयल", "مینوئل گیئر باکس آئل", "زيت القير العادي"],
  "FRONT DIFFERENTIAL OIL": ["МАСЛО ПЕРЕДНЕГО РЕДУКТОРА", "आगे के डिफरेंशियल का ऑयल", "اگلے ڈفرینشل کا آئل", "زيت الدفرنس الأمامي"],
  "REAR DIFFERENTIAL OIL": ["МАСЛО ЗАДНЕГО РЕДУКТОРА", "पीछे के डिफरेंशियल का ऑयल", "پچھلے ڈفرینشل کا آئل", "زيت الدفرنس الخلفي"],
  "TRANSFER CASE OIL": ["МАСЛО РАЗДАТКИ", "ट्रांसफर केस ऑयल", "ٹرانسفر کیس آئل", "زيت الدبل"],
  "ENGINE RADIATOR FAN": ["ВЕНТИЛЯТОР РАДИАТОРА", "इंजन रेडिएटर फैन", "انجن ریڈی ایٹر فین", "مروحة رديتر المكينة"],
  "AC CONDENSER FAN": ["ВЕНТИЛЯТОР КОНДИЦИОНЕРА", "एसी कंडेंसर फैन", "اے سی کنڈینسر فین", "مروحة كوندنسر المكيف"],
  "ENGINE RADIATOR": ["РАДИАТОР ДВИГАТЕЛЯ", "इंजन रेडिएटर", "انجن ریڈی ایٹر", "رديتر المكينة"],
  "AC CONDENSER": ["РАДИАТОР КОНДИЦИОНЕРА", "एसी कंडेंसर", "اے سی کنڈینسر", "كوندنسر المكيف"],
  "HEATER CORE": ["РАДИАТОР ПЕЧКИ", "हीटर कोर", "ہیٹر کور", "رديتر الدفاية"],
  "AC COMPRESSOR": ["КОМПРЕССОР КОНДИЦИОНЕРА", "एसी कंप्रेसर", "اے سی کمپریسر", "كمبروسر المكيف"],
  "AIR SUSPENSION COMPRESSOR": ["КОМПРЕССОР ПНЕВМОПОДВЕСКИ", "एयर सस्पेंशन कंप्रेसर", "ایئر سسپنشن کمپریسر", "كمبروسر تعليق الهواء"]
};
function partWord(text, lang) {
  if (lang === "en") return text;
  return PART_WORDS[text]?.[AT[lang]];
}

// src/domain/parts/dispute.ts
var ofType = (p, ...t) => p.events.filter((e) => t.includes(e.t));
function causesOf(p) {
  const out = [];
  const order = lastOrder(p);
  const got = lastGot(p);
  const wrong = p.check && !p.check.ok ? p.check : void 0;
  const confirmed = ofType(p, "confirmed");
  for (const v of p.versions) {
    if (v.by.kind !== "mechanic") continue;
    const before = confirmed.filter((e) => e.ver < v.n && e.at <= v.at);
    const conf = before[before.length - 1];
    if (!conf?.d.spec) continue;
    const d = specDiff({ ...conf.d.spec, car: void 0 }, { ...v.spec, car: void 0 });
    if (d.length) out.push({ cause: "A", events: [conf.id, v.event], a: d.map((x) => x.a).join(" · "), b: d.map((x) => x.b).join(" · ") });
  }
  const after = p.correction ?? p.refusal;
  if (after && confirmed.some((e) => e.at <= after.at) && !out.some((x) => x.cause === "A")) out.push({ cause: "A", events: [confirmed[confirmed.length - 1].id, after.event] });
  const od = orderDiff(p);
  if (order && od.length) {
    const conf = p.confs.filter((c) => c.at <= order.at).pop();
    out.push({ cause: "B", events: [conf.event, order.event], a: od.map((x) => x.a).join(" · "), b: od.map((x) => x.b).join(" · ") });
  }
  const box = got?.boxPn;
  const own = got?.partPn;
  const boxOk = !!box && !!order?.pn && (pnKey(box) === pnKey(order.pn) || supersededBy(p, box, order.pn));
  const inside = !!box && !!own && pnKey(box) !== pnKey(own) && !supersededBy(p, box, own) || got?.packed === "other" || wrong?.code === "box_differs";
  if (got && inside) out.push({ cause: "H", events: [...order ? [order.event] : [], got.event, ...wrong ? [wrong.event] : []], ...box ? { a: box } : {}, ...own ? { b: own } : {} });
  const gd = gotDiff(p);
  if (got && order && gd.length && !(inside && boxOk)) out.push({ cause: "C", events: [order.event, got.event], a: gd.map((x) => x.a).join(" · "), b: gd.map((x) => x.b).join(" · ") });
  const modified = p.events.filter((e) => e.d.code === "modified");
  if (modified.length) out.push({ cause: "G", events: modified.map((e) => e.id) });
  const pnCame = gotPn(got);
  const asOrdered = !!order?.pn && !!pnCame && !gd.length;
  const badSeal = [p.oem, p.fit].filter((s) => s && !s.ok);
  if (wrong && asOrdered && !od.length && wrong.code !== "damaged" && wrong.code !== "incomplete" && !inside && !modified.length || badSeal.length)
    out.push({ cause: "D", events: [...wrong && asOrdered ? [order.event, wrong.event] : [], ...badSeal.map((s) => s.event)], ...order?.pn ? { a: order.pn } : {} });
  const unclear = ofType(p, "ordered").filter((e) => e.d.unconfirmed?.includes("clarify"));
  const askedLate = order ? ofType(p, "checked").filter((e) => e.at <= order.at && e.d.questions?.some((q) => q.need)) : [];
  const answeredBefore = order ? ofType(p, "answered").some((e) => e.at <= order.at) || p.confs.some((c) => c.at <= order.at) : true;
  if (unclear.length) out.push({ cause: "E", events: unclear.map((e) => e.id) });
  else if (order && askedLate.length && !answeredBefore) out.push({ cause: "E", events: [askedLate[askedLate.length - 1].id, order.event] });
  if (!out.length || missingOf(p).includes("confirmation")) out.push({ cause: "F", events: order ? [order.event] : [] });
  return out;
}
function missingOf(p) {
  const order = lastOrder(p);
  const got = lastGot(p);
  const out = [];
  if (!(order ? p.confs.some((c) => c.at <= order.at) : p.confs.length)) out.push("confirmation");
  if (!order) out.push("order");
  if (!got) out.push("received");
  else {
    if (!gotPn(got)) out.push("received_pn");
    if (!p.proofs.some((x) => ["box", "label", "part", "compare"].includes(x.kind))) out.push("received_photo");
    if (!p.check) out.push("mechanic_check");
  }
  if (!p.spec.car.vin) out.push("vin");
  if (!p.spec.pn && !order?.pn) out.push("pn");
  else if (!p.oem) out.push("oem_check");
  return out;
}
function compareRows(p) {
  const order = lastOrder(p);
  const got = lastGot(p);
  const conf = order ? p.confs.filter((c) => c.at <= order.at).pop() ?? p.confs[p.confs.length - 1] : p.confs[p.confs.length - 1];
  const of = (kinds, ver) => p.proofs.filter((x) => kinds.includes(x.kind) && (ver === void 0 || x.ver === ver));
  const rows = [
    { k: "requested", text: p.first.text, at: p.first.at, by: p.first.by.name, role: p.first.by.role, ver: 1, qty: p.versions[0].spec.qty, pn: p.versions[0].spec.pn, photos: of(["old", "place", "damage", "diagram", "catalogue", "marked"], 1) },
    conf ? { k: "confirmed", text: conf.spec.name, qty: conf.spec.qty, pn: conf.spec.pn, at: conf.at, by: conf.by.name, role: conf.by.role, ver: conf.ver, photos: conf.ver === 1 ? [] : of(["old", "place", "damage", "diagram", "catalogue", "marked"], conf.ver) } : { k: "confirmed", photos: [] },
    order ? { k: "ordered", text: order.name, qty: order.qty, pn: order.pn, at: order.at, by: order.by.name, role: order.by.role, ver: order.ver, differs: orderDiff(p).length > 0, photos: [] } : { k: "ordered", photos: [] },
    got ? { k: "received", text: got.name, pn: gotPn(got), at: got.at, by: got.by.name, role: got.by.role, differs: gotDiff(p).length > 0 || got.packed === "other", photos: of(["box", "label", "part", "compare"]) } : { k: "received", photos: [] }
  ];
  const against = conf?.spec ?? p.versions[0].spec;
  rows.push({ k: "now", text: p.spec.name, qty: p.spec.qty, pn: p.spec.pn, at: p.versions[p.versions.length - 1].at, by: p.versions[p.versions.length - 1].by.name, role: p.versions[p.versions.length - 1].by.role, ver: p.ver, differs: specDiff({ ...against, car: void 0 }, { ...p.spec, car: void 0 }).length > 0, photos: p.ver !== 1 && p.ver !== conf?.ver ? of(["old", "place", "damage", "marked"], p.ver) : [] });
  return rows;
}
var disputable = (p) => !!p.dispute?.open || !!(p.check && !p.check.ok) || p.buy !== "none" && (orderDiff(p).length > 0 || gotDiff(p).length > 0 || !!lastOrder(p) && lastOrder(p).ver < p.ver);

// src/domain/parts/history.ts
var model = (c) => `${(c.make ?? "").trim().toUpperCase()} ${(c.model ?? "").trim().toUpperCase()}`.trim();
var what = (name) => wordsOf(name).what.join(" ");
function hintsFor(p, all) {
  const mine = what(p.spec.name);
  if (!mine) return [];
  const out = [];
  for (const x of all) {
    if (x.id === p.id || what(x.spec.name) !== mine) continue;
    const same = !!p.spec.car.vin && !!x.spec.car.vin && p.spec.car.vin.toUpperCase() === x.spec.car.vin.toUpperCase();
    if (!same && (!model(p.spec.car) || model(p.spec.car) !== model(x.spec.car))) continue;
    const car = same ? "same" : "model";
    if (x.check && !x.check.ok || x.dispute || x.buy === "returned") {
      const causes = x.dispute?.closed?.causes.length ? x.dispute.closed.causes : causesOf(x).map((c) => c.cause);
      out.push({ kind: "issue", part: x.id, orderId: x.orderId, at: x.events[x.events.length - 1].at, name: x.spec.name, ...x.spec.pn ? { pn: x.spec.pn } : {}, causes: [...new Set(causes)], car });
    } else if (x.check?.ok && x.oem?.ok && x.spec.pn && wordsOf(x.spec.name).spots.join() === wordsOf(p.spec.name).spots.join() && pnKey(x.spec.pn) !== pnKey(p.spec.pn)) {
      out.push({ kind: "number", part: x.id, orderId: x.orderId, at: x.check.at, name: x.spec.name, pn: x.spec.pn, car });
    }
  }
  const rank = (h) => (h.kind === "issue" ? 0 : 2) + (h.car === "same" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || (a.at < b.at ? 1 : -1)).slice(0, 4);
}
var KEYS = ["requests", "incomplete", "changedAfterConfirm", "changedAfterOrder", "orderMistakes", "supplierMistakes", "fitment", "returns", "overrides", "noEvidence"];
var settled = (p) => p.dispute?.closed ? p.dispute.closed.causes : [];
function statsOf(all, from, to) {
  const list = all.filter((p) => !p.legacy || p.asked || p.confs.length).filter((p) => p.first.at >= from && p.first.at < to);
  const hit = (p, at) => ({ id: p.id, orderId: p.orderId, name: p.spec.name, at: at ?? p.first.at });
  const count = (ps) => {
    const rows = new Map(KEYS.map((k) => [k, { k, n: 0, parts: [] }]));
    const add = (k, p, at) => {
      const r = rows.get(k);
      r.n += 1;
      r.parts.push(hit(p, at));
    };
    for (const p of ps) {
      add("requests", p);
      if (p.events.some((e) => e.t === "checked" && e.d.questions?.some((q) => q.need))) add("incomplete", p);
      const found = causesOf(p);
      const said = settled(p);
      const has = (c) => said.length ? said.includes(c) : found.some((f) => f.cause === c);
      const order = lastOrder(p);
      const changed = p.versions.find((v) => v.by.kind === "mechanic" && p.confs.some((c) => c.ver < v.n && c.at <= v.at));
      if (changed) add(order && order.at <= changed.at ? "changedAfterOrder" : "changedAfterConfirm", p, changed.at);
      if (order && has("B")) add("orderMistakes", p, order.at);
      if (lastGot(p) && (has("C") || has("H"))) add("supplierMistakes", p, lastGot(p).at);
      if (has("D") || has("G")) add("fitment", p, p.check?.at);
      if (p.events.some((e) => e.t === "returned")) add("returns", p, p.returned?.at);
      if (p.events.some((e) => e.t === "override")) add("overrides", p, p.override?.at);
      if (p.check && !p.check.ok || p.dispute) {
        if (has("F")) add("noEvidence", p);
      }
    }
    return [...rows.values()];
  };
  const minutes = (ps) => {
    const took = ps.flatMap((p) => {
      const asked = p.events.find((e) => e.t === "asked");
      const conf = asked && p.confs.find((c) => c.at >= asked.at);
      return asked && conf ? [(Date.parse(conf.at) - Date.parse(asked.at)) / 6e4] : [];
    });
    return took.length ? Math.round(took.reduce((a, b) => a + b, 0) / took.length) : void 0;
  };
  const people = /* @__PURE__ */ new Map();
  for (const p of list) {
    const who = p.confs[p.confs.length - 1]?.by ?? p.asked?.to ?? (p.first.by.kind === "mechanic" ? p.first.by : void 0);
    if (!who?.id) continue;
    const row = people.get(who.id) ?? { id: who.id, name: who.name, ps: [] };
    row.ps.push(p);
    people.set(who.id, row);
  }
  const lossy = list.filter((p) => p.dispute?.closed?.lossFils);
  const groups = { objective: [], mistakes: [], unknown: [] };
  for (const p of list) {
    if (!p.dispute && !(p.check && !p.check.ok)) continue;
    const said = settled(p);
    const h = hit(p, p.check?.at ?? p.dispute?.at);
    if (!said.length || said.every((c) => c === "F")) groups.unknown.push(h);
    else if (said.every((c) => c === "D" || c === "G" || c === "F")) groups.objective.push(h);
    else groups.mistakes.push(h);
  }
  return {
    from,
    to,
    rows: count(list),
    people: [...people.values()].map((x) => ({ id: x.id, name: x.name, rows: count(x.ps), ...minutes(x.ps) !== void 0 ? { confirmMinutes: minutes(x.ps) } : {} })).sort((a, b) => b.rows[0].n - a.rows[0].n),
    lossFils: lossy.reduce((s, p) => s + p.dispute.closed.lossFils, 0),
    lossParts: lossy.map((p) => hit(p, p.dispute.closed.at)),
    lostMinutes: list.reduce((s, p) => s + (p.dispute?.closed?.minutes ?? 0), 0),
    ...minutes(list) !== void 0 ? { confirmMinutes: minutes(list) } : {},
    groups
  };
}
function partCounts(parts) {
  const on = parts.filter((p) => !p.off);
  const confirmed = on.filter((p) => validConf(p)).length;
  const clarify = on.filter((p) => !validConf(p) && openNeeds(p).length > 0).length;
  return { all: on.length, confirmed, clarify, pending: on.length - confirmed - clarify, issues: on.filter((p) => p.check && !p.check.ok || p.dispute?.open).length };
}

// src/domain/plates.ts
var EMIRATES = [
  { code: "DXB", en: "Dubai", ru: "Дубай" },
  { code: "SHJ", en: "Sharjah", ru: "Шарджа" },
  { code: "AUH", en: "Abu Dhabi", ru: "Абу-Даби" },
  { code: "AJM", en: "Ajman", ru: "Аджман" },
  { code: "RAK", en: "Ras Al Khaimah", ru: "Рас-эль-Хайма" },
  { code: "UAQ", en: "Umm Al Quwain", ru: "Умм-эль-Кайвайн" },
  { code: "FUJ", en: "Fujairah", ru: "Фуджейра" }
];
function normalizePlatePart(s) {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
function normalizePlate(p) {
  return { emirate: p.emirate, code: normalizePlatePart(p.code), number: normalizePlatePart(p.number) };
}
function emirateName(e, lang) {
  const found = EMIRATES.find((x) => x.code === e);
  return found ? found[lang] : e;
}
function formatPlate(p, lang = "en") {
  const n = normalizePlate(p);
  if (!n.number) return "";
  return [emirateName(n.emirate, lang), n.code, n.number].filter(Boolean).join(" ");
}

// src/domain/parts/line.ts
var one = (x, n) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, n);
function carOfJob(vehicleId, v) {
  if (!v || !vehicleId) return {};
  let plate = "";
  try {
    plate = v.plate ? formatPlate(v.plate, "en") : "";
  } catch {
    plate = "";
  }
  const car = { id: vehicleId };
  if (v.vin) car.vin = v.vin;
  if (plate) car.plate = plate;
  if (v.make) car.make = v.make;
  if (v.model) car.model = v.model;
  if (v.year) car.year = v.year;
  if (v.engine) car.engine = v.engine;
  return car;
}
var BOUGHT = { ordered: "ordered", in_transit: "ordered", received: "received", installed: "installed", returned: "returned" };
function seeLine(item, car, shopName, reason) {
  const gone = !item || item.kind !== "part" ? "removed" : item.approvalState === "declined" || item.approvalState === "cancelled" ? "cancelled" : void 0;
  if (!item || gone) return { names: [], qty: 0, car, gone: gone ?? "removed" };
  const names = [item.titleEn, item.titleRu, item.aiName && item.aiName.to === item.titleEn ? item.aiName.from : ""].map((x) => one(x, 120)).filter(Boolean);
  const kind = one([item.brand, item.detail].filter(Boolean).join(" · "), 80);
  return {
    names,
    qty: Number(item.qty) || 1,
    unit: item.unit,
    ...item.partNumber ? { pn: item.partNumber } : {},
    car,
    bought: BOUGHT[item.procurementStatus ?? ""] ?? "none",
    ...item.fromStock ? { stock: true } : {},
    ...item.supplierId ? { shop: { id: item.supplierId, name: one(shopName, 80) } } : {},
    ...kind ? { kind } : {},
    ...reason ? { reason } : {}
  };
}

// src/domain/crew.ts
function mechanicsOf(order) {
  return order.mechanicIds ?? (order.mechanicId ? [order.mechanicId] : []);
}
export {
  DISPUTE_CAUSES,
  PART_LANGS,
  PartError,
  STATEMENT,
  applyEvent,
  buyStops,
  carOfJob,
  causesOf,
  cleanSpec,
  compareRows,
  decideAdd,
  decideLine,
  decideManager,
  decideMechanic,
  disputable,
  foldPart,
  forbiddenWord,
  gotPn,
  guideQuestions,
  hintsFor,
  issuesOf,
  knownPct,
  lastGot,
  lastOrder,
  mechanicsOf,
  missingOf,
  nameWith,
  oemSeal,
  openNeeds,
  partCounts,
  partWord,
  sealText,
  seeLine,
  specMark,
  statsOf,
  statusOf,
  untouched,
  validConf,
  vinKey,
  vinSeal,
  wordsOf
};
