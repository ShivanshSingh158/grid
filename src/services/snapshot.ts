import { describeCircuit, lcdLines } from './monitor.ts';
import type { GridTelemetry } from '../types/grid.ts';

function inlineSvgStyles(clone: SVGSVGElement, source: SVGSVGElement) {
  const rootStyle = getComputedStyle(document.documentElement);
  const vars = [
    '--cad-bg', '--cad-bg-glow', '--cad-panel-head', '--cad-head', '--cad-divider',
    '--cad-box', '--cad-box-subtle', '--cad-stroke', '--cad-ink', '--cad-secondary', '--cad-muted',
    '--cad-accent', '--cad-badge-bg',
    '--net-vb', '--net-5v', '--net-signal', '--net-backup', '--net-fault', '--net-gnd', '--net-off', '--net-off-ink',
    '--wire-pulse', '--wire-pulse-backup', '--wire-pulse-gnd',
    '--tone-safe', '--tone-caution', '--tone-danger', '--tone-tie',
    '--lamp-glow', '--lamp-core', '--lamp-off',
  ];
  const stylePairs = vars.map((name) => `${name}: ${rootStyle.getPropertyValue(name).trim()};`).join(' ');
  clone.setAttribute('style', stylePairs);

  const sourceNodes = source.querySelectorAll('*');
  const cloneNodes = clone.querySelectorAll('*');
  const props = ['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'opacity', 'font-family', 'font-size', 'font-weight', 'letter-spacing'];

  sourceNodes.forEach((el, index) => {
    const target = cloneNodes[index] as SVGElement | undefined;
    if (!target) return;
    const cs = getComputedStyle(el);
    for (const prop of props) {
      const val = cs.getPropertyValue(prop);
      if (val) target.style.setProperty(prop, val);
    }
  });
}

export async function exportDashboardSnapshot(telemetry: GridTelemetry | null, modeTitle: string) {
  const svg = document.querySelector<SVGSVGElement>('svg.circuit-svg');
  if (!svg) throw new Error('Schematic diagram is not visible.');

  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', '1168');
  clone.setAttribute('height', '644');
  inlineSvgStyles(clone, svg);

  const svgMarkup = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not render schematic snapshot.'));
      img.src = svgUrl;
    });

    const scale = 2;
    const width = 1168;
    const headerHeight = 84;
    const height = 644 + headerHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');
    ctx.scale(scale, scale);

    const rootStyle = getComputedStyle(document.documentElement);
    const isDark = document.documentElement.dataset.theme === 'dark';
    ctx.fillStyle = rootStyle.getPropertyValue('--cad-bg').trim() || (isDark ? '#0c1320' : '#f8fafc');
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = isDark ? '#111824' : '#FFFFFF';
    ctx.fillRect(0, 0, width, headerHeight);
    ctx.strokeStyle = isDark ? '#222E42' : '#E4E7EC';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, headerHeight);
    ctx.lineTo(width, headerHeight);
    ctx.stroke();

    ctx.fillStyle = isDark ? '#F1F5F9' : '#101828';
    ctx.font = '700 18px Inter, system-ui, sans-serif';
    ctx.fillText('Self-Healing Microgrid SCADA — Live Circuit Snapshot', 28, 34);

    ctx.fillStyle = isDark ? '#94A3B8' : '#475467';
    ctx.font = '500 13px "IBM Plex Mono", Consolas, monospace';
    const circuit = telemetry ? describeCircuit(telemetry) : null;
    const [lcd1, lcd2] = lcdLines(telemetry);
    const summary = telemetry
      ? `Mode: ${modeTitle}   |   I1: ${telemetry.b1.toFixed(2)} A   I2: ${telemetry.b2.toFixed(2)} A   |   K1: ${circuit?.relays[0] ? 'CLOSED' : 'OPEN'}   K2: ${circuit?.relays[1] ? 'CLOSED' : 'OPEN'}   K3: ${circuit?.relays[2] ? 'CLOSED' : 'OPEN'}   |   LCD: ${lcd1} / ${lcd2}`
      : `Mode: ${modeTitle}   |   Awaiting telemetry`;
    ctx.fillText(summary, 28, 64);

    ctx.fillStyle = '#64748B';
    ctx.font = '500 12px "IBM Plex Mono", Consolas, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(new Date().toLocaleString(), width - 28, 34);
    ctx.textAlign = 'left';

    ctx.drawImage(img, 0, headerHeight, width, 620);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG encoding failed.'))), 'image/png');
    });
    const pngUrl = URL.createObjectURL(pngBlob);
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = 'microgrid-snapshot-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(pngUrl), 1500);
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
