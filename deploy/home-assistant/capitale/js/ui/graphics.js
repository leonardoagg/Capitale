const paths = {
  home: "M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3z",
  wealth: "M3 8h18v12H3z M3 8l13-5 2 5 M16 12h5v4h-5z",
  movements: "M4 8h15m-4-4 4 4-4 4 M20 16H5m4-4-4 4 4 4",
  analysis: "M4 20V5m0 15h17 M8 16v-5m5 5V7m5 9V3",
  table: "M3 4h18v16H3z M3 9h18 M3 14.5h18 M12 9v11",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  eyeOff: "M3 3l18 18 M9.6 5.3c5-1.6 9.5 2.2 12.4 6.7a20 20 0 0 1-3.2 3.8 M6 6.5A20 20 0 0 0 2 12s3.5 7 10 7c1.7 0 3.2-.5 4.5-1.2",
  checking: "M3 9l9-6 9 6H3z M5 19h14M3 22h18M6 11v6m6-6v6m6-6v6",
  deposit: "M4 5h16v15H4z M7 9h3m5 1a2 2 0 1 1 0 4 2 2 0 0 1 0-4z M7 16h3",
  cash: "M2 6h20v12H2z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z M5 12h1m12 0h1",
  bond: "M5 3h14v16l-3-2-4 3-4-3-3 2z M8 7h8m-8 4h6",
  tag: "M3 4h8l10 10-7 7L3 10z M7 8h.1",
  repeat: "m16 2 4 4-4 4 M20 6H8a5 5 0 0 0-5 5m5 11-4-4 4-4 M4 18h12a5 5 0 0 0 5-5",
  archive: "M3 4h18v5H3z M5 9v11h14V9 M10 13h4",
  forward: "m9 5 7 7-7 7",
  settings: "m10 3-.6 2.2-2 .9-2.1-.7-2 3.3 1.6 1.6v3.4l-1.6 1.6 2 3.3 2.1-.7 2 .9.6 2.2h4l.6-2.2 2-.9 2.1.7 2-3.3-1.6-1.6v-3.4l1.6-1.6-2-3.3-2.1.7-2-.9L14 3z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  back: "m14 5-7 7 7 7",
  plus: "M12 5v14 M5 12h14",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  income: "M18 5 6 17m0-8v8h8",
  expense: "M6 18 18 6m-8 0h8v8",
  balance: "M4 9h16M4 15h16",
  calendar: "M4 6h16v15H4z M8 3v6m8-6v6M4 11h16",
  safe: "m12 2 8 4v5c0 5-4 8-8 11-4-3-8-6-8-11V6z M8 12l3 3 5-6"
};

export function svgNode(tag, attributes = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export function icon(name) {
  const svg = svgNode("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true, class: "ui-icon" });
  svg.append(svgNode("path", { d: paths[name] }));
  return svg;
}

// Gli intervalli orizzontali rispettano i giorni trascorsi tra le fotografie.
export function wealthPlotPoints(history) {
  if (!history.length) return [];
  const times = history.map((point) => Date.parse(point.effectiveDate));
  const values = history.map((point) => point.totalCents);
  const low = values.reduce((a, b) => Math.min(a, b));
  const high = values.reduce((a, b) => Math.max(a, b));
  const duration = times.at(-1) - times[0];
  return values.map((value, index) => ({
    x: duration ? 5 + (times[index] - times[0]) / duration * 390 : 200,
    y: high === low ? 53 : 93 - (value - low) / (high - low) * 80
  }));
}

// Seleziona al massimo una data intermedia con spazio sufficiente sui due lati.
export function timelineAxis(dates, left, right) {
  if (!dates.length) return [];
  const times = dates.map((date) => Date.parse(date));
  const duration = times.at(-1) - times[0];
  const fractions = times.map((time) => duration ? (time - times[0]) / duration : .5);
  let middle = -1;
  for (const [index, fraction] of fractions.entries()) {
    if (fraction < .35 || fraction > .65) continue;
    if (middle < 0 || Math.abs(fraction - .5) < Math.abs(fractions[middle] - .5)) middle = index;
  }
  return fractions.map((fraction, index) => ({
    x: left + (right - left) * fraction,
    labelled: index === 0 || index === middle || index === dates.length - 1
  }));
}
