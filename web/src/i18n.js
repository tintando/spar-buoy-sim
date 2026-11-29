/**
 * Italian and English, with Italian as the default.
 *
 * One flat dictionary per language, keyed by dotted strings. A value is either a
 * string or a function of the interpolated parts -- a function rather than a
 * `{0}` placeholder because several of these sentences put the number in a
 * different place in the two languages, and a positional scheme hides that.
 *
 * `t(key)` falls back to English and then to the key itself, so a missing
 * translation degrades to a readable page rather than to `undefined`.
 */

const STORE_KEY = "spar-buoy.lang";
export const LANGS = [["it", "Italiano"], ["en", "English"]];
const DEFAULT_LANG = "it";

const EN = {
  // -- page chrome ------------------------------------------------------------
  "doc.title": "Spar buoy bench",
  "head.eyebrow": "Free-floating camera mast · strip-theory Morison model",
  "head.h1": "Spar buoy bench",
  "head.lede": "Sizes a spar buoy that holds a 360 camera above a lake with as little tilt as possible. At Tp = 1.2 s a lake wave is 2.25 m long, about as long as the buoy, so the loads are integrated strip by strip along the body.",
  "lang.label": "language",
  "transport.speed": "speed",
  "btn.reset": "Reset",
  "btn.pause": "Pause",
  "btn.run": "Run",
  "theme.label": "theme",
  "theme.light": "light",
  "theme.dark": "dark",
  "theme.auto": "auto",
  "status.label": "simulation status",
  "status.running": "running",
  "status.paused": "paused",
  "status.diverged": "diverged",
  "ctrl.reset": "click to return to the starting value",
  "frame.scene": "Cross-section",
  "frame.design": "Design",
  "frame.readouts": "Readouts",
  "frame.charts": "Charts",
  "frame.selftest": "Self-test",
  "legend.water": "water (still level dashed)",
  "verdict.inBand": "inside the wave band",
  "verdict.nearBand": "close to the wave band",
  "verdict.lowGm": "small margin",
  "verdict.unstable": "capsizes",
  "verdict.offPipe": "large waterplane",
  "read.clearanceLow": "under 5 cm over a crest",
  "read.clearanceHit": "crests reach the camera",
  "presets.rowDeleteShort": "× delete",
  "legend.dry": "dry pipe bore (white)",
  "verdict.clear": "clear of the waves",
  "verdict.gmOk": "stable",
  "verdict.onPipe": "small waterplane",
  "verdict.sunk": "camera under water",
  "verdict.ok": "ok",
  "verdict.warn": "marginal",
  "verdict.bad": "fails",
  "value.none": "–",
  "bore.level": "water level inside the pipe",
  "bore.seal": "seal: water below, air above",
  "bore.dry": "sealed pipe: dry inside",
  "bore.full": "pipe flooded to the top",

  // -- scene ------------------------------------------------------------------
  "scene.aria": "The buoy in waves, drawn in section along its axis",
  "stackkey.aria": "The stack end to end, with the waterline marked",
  "badge.settling": "settling…",
  "badge.settlingN": (n) => `settling ${n} designs…`,
  "badge.settlingPct": (p) => `settling… ${p}%`,
  "legend.ballast": "ballast",
  "legend.pipe": "pipe",
  "legend.foam": "foam",
  "legend.rod": "rod",
  "legend.camera": "camera",
  "legend.g": "G, centre of gravity",
  "legend.b": "B, centre of buoyancy",
  "legend.path": "camera path, last 6 s",
  "legend.presets": "saved presets, each in its own colour",

  // -- chips ------------------------------------------------------------------
  "chip.heave": "Heave period",
  "chip.pitch": "Pitch period",
  "chip.stability": "Stability",
  "chip.waterline": "Waterline on",
  "chip.noRestoring": "no restoring",
  "chip.sinks": "sinks",
  "chip.title.heave": (tp) => `heave natural period vs Tp = ${tp} s`,
  "chip.title.pitch": (tp) => `pitch natural period vs Tp = ${tp} s`,
  "chip.title.waterline": "the component the free surface crosses",
  "hyd.sinks": "sinks: even fully under water it weighs more than it displaces",
  "hyd.noWaterline": "no waterline found above the stack",

  // -- the note under the chips ----------------------------------------------
  "note.wavelength": (lam, body, ratio) =>
    `Peak wavelength <b>${lam} m</b>, body <b>${body} m</b>: the buoy spans ${ratio} ` +
    `wavelengths, so the loads are integrated strip by strip.`,
  "note.bm": (bm, above) =>
    ` BM is ${bm} mm, so stability comes down to KB &gt; KG: ` +
    `B ${above ? "is" : "is <em>not</em>"} above G.`,
  // -- component names (the waterline chip reads one of these) ----------------
  "part.ballast": "ballast",
  "part.pipe": "pipe",
  "part.foam": "foam",
  "part.rod": "rod",
  "part.camera": "camera",
  // The waterline can also land off the ends of the stack. Both are unreachable for a
  // positive-mass body, but they are the only names that are not segment names.
  "part.aboveStack": "above the stack",
  "part.belowKeel": "below the keel",

  // -- charts -----------------------------------------------------------------
  "chart.tilt.title": "Camera tilt",
  "chart.tilt.aria": "Camera tilt over the last 30 seconds",
  "chart.sway.title": "Camera sway",
  "chart.sway.sub": "Drift removed: this is the wobble, not the travel.",
  "chart.sway.aria": "Camera sway over the last 30 seconds",
  "chart.psd.title": "Tilt spectrum",
  "chart.psd.sub": "Where the tilt energy sits, against the wave peak and both natural periods.",
  "chart.psd.aria": "Power spectral density of camera tilt",
  "chart.rao.title": "Response by wave period",
  "chart.rao.sub": "Regular waves, H = 6 cm. Below the dashed wave-slope line the buoy tilts less than the water surface.",
  "chart.rao.aria": "Tilt response amplitude operator",
  "axis.deg": "°",
  "axis.s": "s",
  "axis.cm": "cm",
  "axis.psd": "°²/Hz",
  "axis.hz": "Hz",
  "axis.raoY": "deg per m of amplitude",
  "axis.raoX": "wave period, s",
  "series.live": "live",
  "series.cameraTilt": "camera tilt",
  "series.waveSlope": "wave slope",
  "marker.waves": (tp) => `waves ${tp}s`,
  "marker.heave": (t) => `heave ${t}s`,
  "marker.pitch": (t) => `pitch ${t}s`,
  "marker.tHeave": "T heave",
  "marker.tPitch": "T pitch",

  // -- RAO sweep --------------------------------------------------------------
  "rao.noEquilibrium": "no equilibrium, nothing to sweep",
  "rao.sweeping": (n, total) => `sweeping… ${n}/${total}`,
  "rao.sweepingN": (designs, n, total) => `sweeping ${designs} designs… ${n}/${total}`,
  "rao.worst": (tilt, period) => `worst tilt ${tilt}° per m of amplitude at T = ${period} s`,
  "rao.none": "the sweep found no usable response",

  // -- compare ----------------------------------------------------------------
  "compare.title": "Compare",
  "compare.hint": "Ticked presets in the same sea, over the same 30 s window.",
  "compare.design": "design",
  "compare.tilt": "tilt",
  "compare.sway": "sway",
  "compare.theave": "T heave",
  "compare.draft": "draft",

  // -- presets ----------------------------------------------------------------
  "presets.title": "Presets",
  "presets.hint": "Save the design, tick it, and it runs beside the live one in the same sea.",
  "presets.placeholder": "name this design",
  "presets.nameAria": "name for a new preset",
  "presets.save": "Save current",
  "presets.export": "Export",
  "presets.import": "Import",
  "presets.exportTitle": "write the whole list to a JSON file",
  "presets.importTitle": "merge a JSON file back into the list",
  "presets.importFail": (msg) => `Could not import that file: ${msg}`,
  "presets.blocked": "Browser storage is blocked, so this list is lost on reload. Export it to keep it.",
  "presets.empty": "Nothing saved yet. Save this design to compare the next one against it.",
  "presets.full": (max) =>
    `${max} at most: each ghost is a full simulation, about 1 ms per frame. ` +
    `At 3× speed with ${max} ghosts the page drops below 60 fps.`,
  "presets.count": (on, max) => `${on} of ${max} ghosts running.`,
  "presets.defaultName": (n) => `design ${n}`,
  "presets.rowTick": "simulate this design alongside the live one",
  "presets.rowName": "preset name",
  "presets.rowOutline": "outline colour",
  "presets.rowFill": "fill colour",
  "presets.rowAlpha": "fill opacity",
  "presets.rowLoad": "Load",
  "presets.rowLoadTitle": "copy this design back into the controls",
  "presets.rowDelete": "delete this preset",
  "presets.rowDeleteAria": (name) => `delete ${name}`,
  "presets.noList": "no preset list in that file",
  "presets.noUsable": "no usable presets in that file",

  // -- hull -------------------------------------------------------------------
  "hull.title": "Hull",
  "hull.hint": "Ballast sets the draft; pipe length sets how low the ballast hangs.",
  "hull.ballast": "Ballast mass",
  "hull.ballastHint": "A ball at the bottom of the pipe. Its diameter follows from mass and material.",
  "hull.trim": "Trim ballast to the pipe",
  "hull.trimFail": "no ballast works",
  "hull.trimFrac": "…to this point up the pipe",
  "hull.trimFracHint": "Where the waterline should cross the pipe. A flooded 25 mm pipe cuts the surface with 1.1 cm\u00b2 of wall, so 1 g of ballast moves it about 1 cm.",
  "hull.pipeLen": "Pipe length",
  "hull.pipeD": "Pipe outer diameter",
  "hull.pipeWall": "Pipe wall thickness",
  "hull.pipeSolid": "solid",
  "hull.pipeRho": "Pipe material density",
  "hull.pipeRhoHint": "PVC-U is 1400 kg/m\u00b3. Pipe mass above G costs GM; a lighter pipe wins it back.",
  "hull.bore": "Pipe bore",
  "hull.bore.open": "open: floods to the waterline",
  "hull.bore.sealed": "sealed: air all the way up",
  "hull.bore.aboveFoam": "flooded to the foam top, sealed above",
  "hull.boreHint": "Open: water fills the pipe to the waterline and moves with the buoy as added mass; only the wall floats. Sealed: the air column adds buoyancy. Sealed above the foam: the waterline crosses sealed pipe, 4.9 cm\u00b2 of waterplane instead of 1.1 cm\u00b2 of wall.",
  // -- foam -------------------------------------------------------------------
  "foam.title": "Foam",
  "foam.hint": "Keep it under water: a waterline on 90 mm foam is 63.6 cm\u00b2 of waterplane and puts the heave period among the waves. The discs are drilled and threaded on the pipe.",
  "foam.h": "Foam height",
  "foam.hHint": "Whole 3 cm slab layers, no taller than the pipe.",
  "foam.d": "Foam diameter",
  "foam.at": "Foam position",
  "foam.atHint": "Height of the lowest disc above the pipe bottom. The strongest lever on GM.",
  "foam.stacked": (stacks) =>
    "This design has several foam runs: " +
    stacks.map((s) => `${s.n} \u00d7 ${(s.d * 1e3).toFixed(1)} mm discs from `
      + `${(s.at * 1e2).toFixed(1)} cm up the pipe`).join("; ") +
    ". The three sliders edit one run, so they are locked while it is loaded.",
  "foam.type": "Foam type",
  "foam.eps": "EPS, 20 kg/m³",
  "foam.xps": "XPS closed-cell, 35 kg/m³",
  "foam.pu": "PU, 45 kg/m³",
  "foam.absorb": "Water absorbed",

  // -- mast -------------------------------------------------------------------
  "mast.title": "Mast",
  "mast.hint": "A longer rod adds pitch inertia and moves the pitch period away from the waves. Within buildable lengths, longer is steadier.",
  "mast.rodLen": "Rod length",
  "mast.rodD": "Rod diameter",
  "mast.rodMat": "Rod material",
  "mast.rodMatHint": "The default is the 140 g, 1.14 m stick. Pick the real rod if you know it: mass this high costs more GM than anything else.",
  "mast.camMass": "Camera mass",
  "mast.ballastMat": "Ballast material",
  "rod.fixed": "fixed-mass stick (same weight at any length)",
  "rod.generic": "generic stick",
  "rod.carbon": "23x1.0 mm carbon tube",
  "rod.aluminium": "23x1.5 mm aluminium tube",
  "rod.pvc_solid": "23 mm solid PVC rod",
  "rod.pvc_tube": "23x3.0 mm PVC tube",
  "mat.steel": "steel, 7850 kg/m³",
  "mat.lead": "lead, 11340 kg/m³",
  "mat.stainless": "stainless, 7900 kg/m³",

  // -- sea --------------------------------------------------------------------
  "sea.title": "Sea state",
  "sea.hint": "At Tp = 1.2 s a lake wave is only 2.25 m long.",
  "sea.mode": "Sea",
  "sea.mode.preset": "named lake condition",
  "sea.mode.custom": "custom Hs and Tp",
  "sea.mode.wind": "from wind speed and fetch",
  "sea.mode.regular": "one regular wave",
  "sea.condition": "Condition",
  "sea.cond.glassy": "dead calm",
  "sea.cond.ripple": "light air",
  "sea.cond.light-chop": "light chop",
  "sea.cond.breezy": "breezy",
  "sea.cond.windy": "windy",
  "sea.condLine": (name, hs, tp) => `${name}: Hs ${hs} cm, Tp ${tp} s`,
  "sea.hs": "Significant height Hs",
  "sea.tp": "Peak period Tp",
  "sea.regH": "Wave height H",
  "sea.regT": "Wave period T",
  "sea.fetch": "Fetch",
  "sea.depth": "Lake depth",
  "sea.wind": "Wind speed",
  "sea.windHint": "Sets the static heel and the wind load in every mode. It makes the waves only in \u201cfrom wind speed and fetch\u201d.",
  "sea.gust": "Gust intensity",
  "sea.components": "Spectral components",

  // -- readouts ---------------------------------------------------------------
  "read.still": "Still water",
  "read.draft": "Draft",
  "read.mass": "Mass",
  "read.volume": "Displaced volume",
  "read.ballastd": "Ballast ball Ø",
  "read.awp": "Waterplane area",
  "read.gm": "GM",
  "read.freeboard": "Camera above water",
  "read.theave": "T heave",
  "read.tpitch": "T pitch",
  "read.heel": "Static wind heel",
  "read.motion": "Camera motion",
  "read.motionHint": "Last 30 s of the live run.",
  "read.tilt": "Tilt RMS",
  "read.tiltPeak": "Tilt peak",
  "read.rate": "Tilt rate RMS",
  "read.ratePeak": "Tilt rate peak",
  "read.sway": "Sway RMS",
  "read.swayPeak": "Sway peak",
  "read.heave": "Heave RMS",
  "read.drift": "Drift",
  "read.clearance": "Worst clearance over a crest",
  "read.fdom": "Dominant tilt frequency",
  "read.tdom": "… as a period",

  // -- self-test --------------------------------------------------------------
  "st.button": "Self-test against the Python engine",
  "st.note": "The physics is a formula-for-formula port of the Python engine. The self-test replays that engine's saved cases (geometry, statics, wave kinematics, a full force assembly, step-by-step integration) and flags any difference.",
  "st.loading": "loading reference_cases.json…",
  "st.loadFail": (msg) =>
    `<span class="is-bad">could not load reference_cases.json (${msg}).</span> ` +
    `Serve the page over HTTP, or use the bundle from <code>tools/bundle_web.py</code>, ` +
    `which carries the cases inline.`,
  "st.failed": (failed, total) => `${failed} of ${total} checks FAILED`,
  "st.passed": (total) => `all ${total} checks agree with Python`,
  "st.sub": (version, generated, worst) =>
    `engine ${version}, cases generated ${generated}, worst relative error ${worst}`,
  "st.fail": (label, got, want) => `${label}: got ${got}, expected ${want}`,
  "st.more": (n) => `… and ${n} more`,
  "st.expectedNonFinite": "expected non-finite",
  "st.group.geometry": "Geometry & mass properties",
  "st.group.hydrostatics": "Hydrostatics & natural periods",
  "st.group.waves": "Wave kinematics",
  "st.group.forces": "Force assembly",
  "st.group.integration": "Time integration (RK4, step for step)",
};

const IT = {
  // -- page chrome ------------------------------------------------------------
  "doc.title": "Banco prova boa spar",
  "head.eyebrow": "Asta porta-fotocamera galleggiante \u00b7 modello di Morison a strisce",
  "head.h1": "Banco prova boa spar",
  "head.lede": "Dimensionamento di una boa spar che regge una fotocamera 360 sopra un lago con il minimo di inclinazione. Con Tp = 1,2 s un'onda di lago \u00e8 lunga 2,25 m, quanto la boa, per cui i carichi si integrano a strisce lungo il corpo.",
  "lang.label": "lingua",
  "transport.speed": "velocità",
  "btn.reset": "Azzera",
  "btn.pause": "Pausa",
  "btn.run": "Avvia",
  "theme.label": "tema",
  "theme.light": "chiaro",
  "theme.dark": "scuro",
  "theme.auto": "auto",
  "status.label": "stato della simulazione",
  "status.running": "in esecuzione",
  "status.paused": "in pausa",
  "status.diverged": "divergente",
  "ctrl.reset": "clic per tornare al valore iniziale",
  "frame.scene": "Sezione",
  "frame.design": "Progetto",
  "frame.readouts": "Letture",
  "frame.charts": "Grafici",
  "frame.selftest": "Autoverifica",
  "legend.water": "acqua (livello statico tratteggiato)",
  "verdict.inBand": "dentro la banda d'onda",
  "verdict.nearBand": "a ridosso della banda d'onda",
  "verdict.lowGm": "margine scarso",
  "verdict.unstable": "si capovolge",
  "verdict.offPipe": "area di galleggiamento grande",
  "read.clearanceLow": "meno di 5 cm sulla cresta",
  "read.clearanceHit": "le creste arrivano alla fotocamera",
  "presets.rowDeleteShort": "× elimina",
  "legend.dry": "interno del tubo asciutto (bianco)",
  "verdict.clear": "lontano dalle onde",
  "verdict.gmOk": "stabile",
  "verdict.onPipe": "area di galleggiamento ridotta",
  "verdict.sunk": "fotocamera sott'acqua",
  "verdict.ok": "ok",
  "verdict.warn": "al limite",
  "verdict.bad": "non va",
  "value.none": "–",
  "bore.level": "livello dell'acqua nel tubo",
  "bore.seal": "tappo: acqua sotto, aria sopra",
  "bore.dry": "tubo chiuso: asciutto dentro",
  "bore.full": "tubo allagato fino in cima",

  // -- scene ------------------------------------------------------------------
  "scene.aria": "Sezione longitudinale della boa fra le onde",
  "stackkey.aria": "La colonna per intero, con la linea di galleggiamento segnata",
  "badge.settling": "assestamento…",
  "badge.settlingN": (n) => `assestamento di ${n} progetti…`,
  "badge.settlingPct": (p) => `assestamento… ${p}%`,
  "legend.ballast": "zavorra",
  "legend.pipe": "tubo",
  "legend.foam": "schiuma",
  "legend.rod": "asta",
  "legend.camera": "fotocamera",
  "legend.g": "G, baricentro",
  "legend.b": "B, centro di carena",
  "legend.path": "traiettoria della fotocamera, ultimi 6 s",
  "legend.presets": "preset salvati, ognuno col suo colore",

  // -- chips ------------------------------------------------------------------
  "chip.heave": "Periodo di sussulto",
  "chip.pitch": "Periodo di beccheggio",
  "chip.stability": "Stabilità",
  "chip.waterline": "Galleggia su",
  "chip.noRestoring": "nessun richiamo",
  "chip.sinks": "affonda",
  "chip.title.heave": (tp) => `periodo proprio di sussulto rispetto a Tp = ${tp} s`,
  "chip.title.pitch": (tp) => `periodo proprio di beccheggio rispetto a Tp = ${tp} s`,
  "chip.title.waterline": "l'elemento tagliato dal pelo libero",
  "hyd.sinks": "affonda: anche tutta immersa pesa pi\u00f9 dell'acqua che sposta",
  "hyd.noWaterline": "nessuna linea di galleggiamento sopra la boa",

  // -- the note under the chips ----------------------------------------------
  "note.wavelength": (lam, body, ratio) =>
    `Lunghezza d'onda di picco <b>${lam} m</b>, corpo <b>${body} m</b>: la boa copre ${ratio} ` +
    `lunghezze d'onda, per questo i carichi si integrano a strisce.`,
  "note.bm": (bm, above) =>
    ` BM vale ${bm} mm, quindi la stabilità si riduce a KB &gt; KG: ` +
    `B ${above ? "sta" : "<em>non</em> sta"} sopra G.`,
  // -- component names --------------------------------------------------------
  "part.ballast": "zavorra",
  "part.pipe": "tubo",
  "part.foam": "schiuma",
  "part.rod": "asta",
  "part.camera": "fotocamera",
  "part.aboveStack": "sopra la boa",
  "part.belowKeel": "sotto la chiglia",

  // -- charts -----------------------------------------------------------------
  "chart.tilt.title": "Inclinazione della fotocamera",
  "chart.tilt.aria": "Inclinazione della fotocamera negli ultimi 30 secondi",
  "chart.sway.title": "Oscillazione laterale della fotocamera",
  "chart.sway.sub": "Deriva tolta: \u00e8 l'oscillazione, non lo spostamento.",
  "chart.sway.aria": "Oscillazione laterale della fotocamera negli ultimi 30 secondi",
  "chart.psd.title": "Spettro dell'inclinazione",
  "chart.psd.sub": "Dove sta l'energia dell'inclinazione, rispetto al picco d'onda e ai due periodi propri.",
  "chart.psd.aria": "Densità spettrale di potenza dell'inclinazione della fotocamera",
  "chart.rao.title": "Risposta al variare del periodo d'onda",
  "chart.rao.sub": "Onde regolari, H = 6 cm. Sotto la linea tratteggiata della pendenza d'onda la boa s'inclina meno della superficie.",
  "chart.rao.aria": "Operatore di ampiezza di risposta in inclinazione",
  "axis.deg": "°",
  "axis.s": "s",
  "axis.cm": "cm",
  "axis.psd": "°²/Hz",
  "axis.hz": "Hz",
  "axis.raoY": "gradi per m di ampiezza",
  "axis.raoX": "periodo d'onda, s",
  "series.live": "attivo",
  "series.cameraTilt": "inclinazione fotocamera",
  "series.waveSlope": "pendenza d'onda",
  "marker.waves": (tp) => `onde ${tp}s`,
  "marker.heave": (t) => `sussulto ${t}s`,
  "marker.pitch": (t) => `beccheggio ${t}s`,
  "marker.tHeave": "T sussulto",
  "marker.tPitch": "T beccheggio",

  // -- RAO sweep --------------------------------------------------------------
  "rao.noEquilibrium": "nessun equilibrio, niente da calcolare",
  "rao.sweeping": (n, total) => `calcolo… ${n}/${total}`,
  "rao.sweepingN": (designs, n, total) => `calcolo di ${designs} progetti… ${n}/${total}`,
  "rao.worst": (tilt, period) => `inclinazione peggiore ${tilt}° per m di ampiezza a T = ${period} s`,
  "rao.none": "il calcolo non ha dato una risposta utilizzabile",
  // -- compare ----------------------------------------------------------------
  "compare.title": "Confronto",
  "compare.hint": "Preset spuntati nello stesso mare, sulla stessa finestra di 30 s.",
  "compare.design": "progetto",
  "compare.tilt": "inclinazione",
  "compare.sway": "laterale",
  "compare.theave": "T sussulto",
  "compare.draft": "pescaggio",

  // -- presets ----------------------------------------------------------------
  "presets.title": "Preset",
  "presets.hint": "Salva il progetto, spuntalo e gira accanto a quello attivo nello stesso mare.",
  "presets.placeholder": "nome del progetto",
  "presets.nameAria": "nome del nuovo preset",
  "presets.save": "Salva corrente",
  "presets.export": "Esporta",
  "presets.import": "Importa",
  "presets.exportTitle": "scrive tutta la lista in un file JSON",
  "presets.importTitle": "unisce un file JSON alla lista",
  "presets.importFail": (msg) => `Impossibile importare quel file: ${msg}`,
  "presets.blocked": "Memoria del browser bloccata: la lista si perde al ricaricamento. Esportala per tenerla.",
  "presets.empty": "Nessun preset salvato. Salva questo progetto per confrontarci il prossimo.",
  "presets.full": (max) =>
    `Massimo ${max}: ogni fantasma è una simulazione completa, circa 1 ms per frame. ` +
    `A velocità 3× con ${max} fantasmi la pagina scende sotto i 60 fps.`,
  "presets.count": (on, max) => `${on} fantasmi attivi su ${max}.`,
  "presets.defaultName": (n) => `progetto ${n}`,
  "presets.rowTick": "simula questo progetto accanto a quello attivo",
  "presets.rowName": "nome del preset",
  "presets.rowOutline": "colore del contorno",
  "presets.rowFill": "colore del riempimento",
  "presets.rowAlpha": "opacità del riempimento",
  "presets.rowLoad": "Carica",
  "presets.rowLoadTitle": "riporta questo progetto nei controlli",
  "presets.rowDelete": "elimina questo preset",
  "presets.rowDeleteAria": (name) => `elimina ${name}`,
  "presets.noList": "nessuna lista di preset in quel file",
  "presets.noUsable": "nessun preset utilizzabile in quel file",

  // -- hull -------------------------------------------------------------------
  "hull.title": "Scafo",
  "hull.hint": "La zavorra fissa il pescaggio, la lunghezza del tubo la quota a cui pende la zavorra.",
  "hull.ballast": "Massa di zavorra",
  "hull.ballastHint": "Sfera sul fondo del tubo. Il diametro discende da massa e materiale.",
  "hull.trim": "Assetta la zavorra sul tubo",
  "hull.trimFail": "nessuna zavorra funziona",
  "hull.trimFrac": "\u2026con il galleggiamento a questa quota del tubo",
  "hull.trimFracHint": "Dove deve cadere il galleggiamento sul tubo. Un tubo da 25 mm allagato taglia la superficie con 1,1 cm\u00b2 di parete: 1 g di zavorra lo sposta di circa 1 cm.",
  "hull.pipeLen": "Lunghezza del tubo",
  "hull.pipeD": "Diametro esterno del tubo",
  "hull.pipeWall": "Spessore di parete del tubo",
  "hull.pipeSolid": "pieno",
  "hull.pipeRho": "Densità del materiale del tubo",
  "hull.pipeRhoHint": "PVC-U: 1400 kg/m\u00b3. La massa del tubo sopra G toglie GM; un tubo pi\u00f9 leggero lo recupera.",
  "hull.bore": "Interno del tubo",
  "hull.bore.open": "aperto: allagato fino al galleggiamento",
  "hull.bore.sealed": "chiuso: aria fino in cima",
  "hull.bore.aboveFoam": "allagato fino alla cima della schiuma, chiuso sopra",
  "hull.boreHint": "Aperto: l'acqua riempie il tubo fino al galleggiamento e si muove con la boa come massa aggiunta; galleggia solo la parete. Chiuso: la colonna d'aria d\u00e0 spinta. Chiuso sopra la schiuma: il galleggiamento cade su tubo chiuso, 4,9 cm\u00b2 di area invece di 1,1 cm\u00b2 di parete.",
  // -- foam -------------------------------------------------------------------
  "foam.title": "Schiuma",
  "foam.hint": "Tienila sott'acqua: il galleggiamento su schiuma da 90 mm vale 63,6 cm\u00b2 e porta il periodo di sussulto in mezzo alle onde. I dischi sono forati e infilati sul tubo.",
  "foam.h": "Altezza della schiuma",
  "foam.hHint": "Strati interi di lastra da 3 cm, non pi\u00f9 alta del tubo.",
  "foam.d": "Diametro della schiuma",
  "foam.at": "Posizione della schiuma",
  "foam.atHint": "Quota del disco pi\u00f9 basso dal fondo del tubo. \u00c8 la leva pi\u00f9 forte sul GM.",
  "foam.stacked": (stacks) =>
    "Questo progetto ha più tratti di schiuma: " +
    stacks.map((s) => `${s.n} dischi da ${(s.d * 1e3).toFixed(1)} mm a partire da `
      + `${(s.at * 1e2).toFixed(1)} cm dal fondo del tubo`).join("; ") +
    ". I tre cursori modificano un solo tratto, quindi restano bloccati finché il progetto è caricato.",
  "foam.type": "Tipo di schiuma",
  "foam.eps": "EPS, 20 kg/m³",
  "foam.xps": "XPS a celle chiuse, 35 kg/m³",
  "foam.pu": "PU, 45 kg/m³",
  "foam.absorb": "Acqua assorbita",

  // -- mast -------------------------------------------------------------------
  "mast.title": "Albero",
  "mast.hint": "Un'asta pi\u00f9 lunga aumenta l'inerzia di beccheggio e allontana il periodo dalle onde. Nelle lunghezze costruibili, pi\u00f9 lunga vuol dire pi\u00f9 ferma.",
  "mast.rodLen": "Lunghezza dell'asta",
  "mast.rodD": "Diametro dell'asta",
  "mast.rodMat": "Materiale dell'asta",
  "mast.rodMatHint": "Il default \u00e8 il bastone da 140 g e 1,14 m. Se conosci l'asta vera, sceglila: massa cos\u00ec in alto toglie GM pi\u00f9 di ogni altra cosa.",
  "mast.camMass": "Massa della fotocamera",
  "mast.ballastMat": "Materiale della zavorra",
  "rod.fixed": "bastone a massa fissa (stesso peso a ogni lunghezza)",
  "rod.generic": "bastone generico",
  "rod.carbon": "tubo in carbonio 23x1,0 mm",
  "rod.aluminium": "tubo in alluminio 23x1,5 mm",
  "rod.pvc_solid": "asta piena in PVC da 23 mm",
  "rod.pvc_tube": "tubo in PVC 23x3,0 mm",
  "mat.steel": "acciaio, 7850 kg/m³",
  "mat.lead": "piombo, 11340 kg/m³",
  "mat.stainless": "acciaio inox, 7900 kg/m³",

  // -- sea --------------------------------------------------------------------
  "sea.title": "Moto ondoso",
  "sea.hint": "Con Tp = 1,2 s un'onda di lago \u00e8 lunga appena 2,25 m.",
  "sea.mode": "Onde",
  "sea.mode.preset": "condizione tipica di lago",
  "sea.mode.custom": "Hs e Tp personalizzati",
  "sea.mode.wind": "da velocità del vento e fetch",
  "sea.mode.regular": "una sola onda regolare",
  "sea.condition": "Condizione",
  "sea.cond.glassy": "calma piatta",
  "sea.cond.ripple": "bava di vento",
  "sea.cond.light-chop": "increspatura leggera",
  "sea.cond.breezy": "brezza tesa",
  "sea.cond.windy": "vento teso",
  "sea.condLine": (name, hs, tp) => `${name}: Hs ${hs} cm, Tp ${tp} s`,
  "sea.hs": "Altezza significativa Hs",
  "sea.tp": "Periodo di picco Tp",
  "sea.regH": "Altezza d'onda H",
  "sea.regT": "Periodo d'onda T",
  "sea.fetch": "Fetch",
  "sea.depth": "Profondità del lago",
  "sea.wind": "Velocità del vento",
  "sea.windHint": "D\u00e0 lo sbandamento statico e il carico da vento in ogni modalit\u00e0; genera le onde solo in \u00abda velocit\u00e0 del vento e fetch\u00bb.",
  "sea.gust": "Intensità delle raffiche",
  "sea.components": "Componenti spettrali",

  // -- readouts ---------------------------------------------------------------
  "read.still": "Acqua ferma",
  "read.draft": "Pescaggio",
  "read.mass": "Massa",
  "read.volume": "Volume spostato",
  "read.ballastd": "Ø sfera di zavorra",
  "read.awp": "Area di galleggiamento",
  "read.gm": "GM",
  "read.freeboard": "Fotocamera sopra l'acqua",
  "read.theave": "T sussulto",
  "read.tpitch": "T beccheggio",
  "read.heel": "Sbandamento statico da vento",
  "read.motion": "Moto della fotocamera",
  "read.motionHint": "Ultimi 30 s della simulazione.",
  "read.tilt": "Inclinazione RMS",
  "read.tiltPeak": "Inclinazione di picco",
  "read.rate": "Velocità di inclinazione RMS",
  "read.ratePeak": "Velocità di inclinazione di picco",
  "read.sway": "Oscillazione laterale RMS",
  "read.swayPeak": "Oscillazione laterale di picco",
  "read.heave": "Sussulto RMS",
  "read.drift": "Deriva",
  "read.clearance": "Franco minimo sulla cresta",
  "read.fdom": "Frequenza dominante dell'inclinazione",
  "read.tdom": "… come periodo",

  // -- self-test --------------------------------------------------------------
  "st.button": "Autoverifica sul motore Python",
  "st.note": "La fisica \u00e8 un port, formula per formula, del motore Python. L'autoverifica rigioca i casi salvati da quel motore (geometria, statica, cinematica ondosa, assemblaggio delle forze, integrazione passo passo) e segnala ogni scarto.",
  "st.loading": "caricamento di reference_cases.json…",
  "st.loadFail": (msg) =>
    `<span class="is-bad">impossibile caricare reference_cases.json (${msg}).</span> ` +
    `Apri la pagina via HTTP, oppure usa la build di <code>tools/bundle_web.py</code>, ` +
    `che contiene già i casi.`,
  "st.failed": (failed, total) => `${failed} su ${total} controlli FALLITI`,
  "st.passed": (total) => `tutti i ${total} controlli concordano con Python`,
  "st.sub": (version, generated, worst) =>
    `motore ${version}, casi generati il ${generated}, errore relativo peggiore ${worst}`,
  "st.fail": (label, got, want) => `${label}: ottenuto ${got}, atteso ${want}`,
  "st.more": (n) => `… e altri ${n}`,
  "st.expectedNonFinite": "atteso non finito",
  "st.group.geometry": "Geometria e proprietà di massa",
  "st.group.hydrostatics": "Idrostatica e periodi propri",
  "st.group.waves": "Cinematica ondosa",
  "st.group.forces": "Assemblaggio delle forze",
  "st.group.integration": "Integrazione nel tempo (RK4, passo per passo)",
};

const DICTS = { en: EN, it: IT };

/** Anything not in `LANGS` falls back to the default rather than to an empty page. */
const known = (v) => (LANGS.some(([code]) => code === v) ? v : null);

function stored() {
  try {
    return known(localStorage.getItem(STORE_KEY));
  } catch {
    return null;   // private mode, blocked storage: the default still works
  }
}

let current = stored() || DEFAULT_LANG;

export const lang = () => current;

/** Persist and apply. Returns true when the language actually changed. */
export function setLang(next) {
  const v = known(next);
  if (!v || v === current) return false;
  current = v;
  try {
    localStorage.setItem(STORE_KEY, v);
  } catch {
    /* session-only; the page is already switched */
  }
  document.documentElement.lang = v;
  return true;
}

/**
 * Look up `key`, calling it with `args` when the entry is a function.
 *
 * English is the fallback because it is the language every key is written in
 * first; a key missing from both returns itself, which is visible in the page
 * and therefore gets fixed.
 */
export function t(key, ...args) {
  const hit = DICTS[current]?.[key] ?? EN[key];
  if (hit === undefined) return key;
  return typeof hit === "function" ? hit(...args) : hit;
}

/**
 * Apply the dictionary to the static markup.
 *
 * `data-i18n` sets text, `data-i18n-html` sets markup (the few strings carrying
 * an entity or a `<b>`), and `data-i18n-aria`/`data-i18n-title` set those
 * attributes. Re-running it is what a language change does to the parts of the
 * page that are not rebuilt from script.
 */
export function applyStatic(root = document) {
  document.documentElement.lang = current;
  for (const n of root.querySelectorAll("[data-i18n]")) n.textContent = t(n.dataset.i18n);
  for (const n of root.querySelectorAll("[data-i18n-html]")) n.innerHTML = t(n.dataset.i18nHtml);
  for (const n of root.querySelectorAll("[data-i18n-aria]")) {
    n.setAttribute("aria-label", t(n.dataset.i18nAria));
  }
  for (const n of root.querySelectorAll("[data-i18n-title]")) n.title = t(n.dataset.i18nTitle);
  const title = document.querySelector("title");
  if (title) title.textContent = t("doc.title");
}
