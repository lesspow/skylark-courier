// ui.js — the mission board, briefings, pause card and debrief ledger.
// The 3D coast keeps flying behind every screen: the board is a glass
// panel over a living harbour, not a static menu.

import { MISSIONS, formatTime } from './missions.js';
import { KEY_HELP } from './input.js';

const AMBER = '#ffb84d';
const CREAM = '#f4ead2';
const INK = '#d9e9f5';
const DIM = '#8fb8d4';

function glass(g, x, y, w, h, r = 18) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = 'rgba(7, 15, 25, 0.78)';
  g.fill();
  g.strokeStyle = 'rgba(255, 184, 77, 0.45)';
  g.lineWidth = 1.4;
  g.stroke();
}

function text(g, str, x, y, size, color, align = 'center', weight = 600, spacing = 0) {
  g.font = `${weight} ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  if (spacing && 'letterSpacing' in g) g.letterSpacing = spacing + 'px';
  g.fillText(str, x, y);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
}

export function drawTitleBoard(g, w, h, selected, bests, time) {
  // Soft vignette so the board reads over bright sky.
  const vg = g.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.95);
  vg.addColorStop(0, 'rgba(4,10,18,0.05)');
  vg.addColorStop(1, 'rgba(4,10,18,0.55)');
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);

  const bw = Math.min(1060, w - 48);
  const bh = Math.min(600, h - 40);
  const bx = (w - bw) / 2, by = (h - bh) / 2;
  glass(g, bx, by, bw, bh, 22);

  // Postal masthead.
  text(g, '✈  SHATTERED COAST AIR MAIL  ✈', w / 2, by + 40, 13, AMBER, 'center', 700, 4);
  text(g, 'SKYLARK COURIER', w / 2, by + 84, Math.min(58, bw * 0.062), CREAM, 'center', 900, 6);
  text(g, 'The Golden Route — three sorties, one island, a rival on your wing. Deliver before the light goes',
    w / 2, by + 122, 14.5, INK);
  g.strokeStyle = 'rgba(255,184,77,0.5)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(bx + 60, by + 142); g.lineTo(bx + bw - 60, by + 142);
  g.stroke();

  // Mission cards.
  const cardW = (bw - 90) / 4;
  const cardY = by + 160;
  const cardH = Math.min(252, bh - 330);
  MISSIONS.forEach((m, i) => {
    const x = bx + 30 + i * (cardW + 10);
    const sel = i === selected;
    g.beginPath();
    g.roundRect(x, cardY, cardW, cardH, 14);
    g.fillStyle = sel ? 'rgba(64, 44, 16, 0.92)' : 'rgba(16, 30, 46, 0.88)';
    g.fill();
    g.strokeStyle = sel ? AMBER : 'rgba(140,200,235,0.30)';
    g.lineWidth = sel ? 2.4 : 1.1;
    g.stroke();
    const phaseIcon = { dawn: '🌅', midday: '☀', night: '🌙', dusk: '🌇' }[m.phase];
    text(g, phaseIcon, x + cardW / 2, cardY + 34, 30, CREAM);
    text(g, m.name, x + cardW / 2, cardY + 72, 19, sel ? '#ffe9b0' : CREAM, 'center', 800);
    text(g, m.subtitle, x + cardW / 2, cardY + 95, 11.5, DIM);
    const facts = m.parTime
      ? [`${m.course === 'ringRunner' ? 8 : m.course === 'canyonCourier' ? 8 : 6} rings · par ${formatTime(m.parTime)}`,
         `fuel ${m.fuel} L${m.ceiling ? ' · ceiling ' + m.ceiling + ' m' : ''}`,
         `gold ${formatTime(m.medalTimes[0])}`]
      : ['no rings · no clock', 'full tank · dusk', 'land when you like'];
    facts.forEach((f, j) => text(g, f, x + cardW / 2, cardY + 124 + j * 20, 12, INK));
    const best = bests[m.id];
    if (best) {
      text(g, `BEST ${best.score} · ${best.grade}${best.medal ? ' · ' + best.medal : ''}`,
        x + cardW / 2, cardY + cardH - 24, 11.5, '#7dff9a', 'center', 700);
    } else {
      text(g, 'not flown yet', x + cardW / 2, cardY + cardH - 24, 11.5, DIM);
    }
    if (sel) text(g, '▼', x + cardW / 2, cardY - 14 + Math.sin(time * 4) * 3, 15, AMBER);
  });

  // Controls strip.
  const helpY = cardY + cardH + 34;
  text(g, '← → choose sortie · Enter to brief · click a card to fly it', w / 2, helpY, 13.5, '#ffe9b0', 'center', 700);
  const cols = 4;
  const colW = (bw - 80) / cols;
  KEY_HELP.slice(0, 12).forEach(([key, what], i) => {
    const x = bx + 40 + (i % cols) * colW;
    const y = helpY + 30 + Math.floor(i / cols) * 21;
    text(g, key, x, y, 11.5, AMBER, 'left', 700);
    text(g, what, x + 92, y, 11.5, DIM, 'left');
  });
  return { cardY, cardH, cardW, bx };
}

export function missionCardAt(board, w, x, y) {
  if (!board) return -1;
  for (let i = 0; i < MISSIONS.length; i++) {
    const cx = board.bx + 30 + i * (board.cardW + 10);
    if (x >= cx && x <= cx + board.cardW && y >= board.cardY && y <= board.cardY + board.cardH) return i;
  }
  return -1;
}

export function drawBriefing(g, w, h, mission, time) {
  const bw = Math.min(680, w - 48), bh = 380;
  const bx = (w - bw) / 2, by = (h - bh) / 2;
  glass(g, bx, by, bw, bh, 20);
  text(g, 'SORTIE BRIEFING', w / 2, by + 42, 12, AMBER, 'center', 700, 5);
  text(g, mission.name, w / 2, by + 84, 40, CREAM, 'center', 900);
  text(g, mission.subtitle, w / 2, by + 116, 15, DIM);
  mission.briefing.forEach((line, i) =>
    text(g, line, w / 2, by + 158 + i * 24, 15.5, INK));
  const facts = mission.parTime
    ? `Par ${formatTime(mission.parTime)} · fuel ${mission.fuel} L · gold ${formatTime(mission.medalTimes[0])}` +
      (mission.ceiling ? ` · ceiling ${mission.ceiling} m` : '')
    : `Fuel ${mission.fuel} L · no clock · Esc ends the sortie`;
  text(g, facts, w / 2, by + 252, 13.5, '#ffe9b0', 'center', 700);
  text(g, 'Full throttle with Shift, rotate at 55 knots, follow the gold marker.',
    w / 2, by + 282, 13, DIM);
  const pulse = 0.72 + 0.28 * Math.sin(time * 4);
  g.globalAlpha = pulse;
  text(g, 'PRESS ENTER TO FLY', w / 2, by + 332, 19, AMBER, 'center', 900, 3);
  g.globalAlpha = 1;
  text(g, 'Esc for the board', w / 2, by + 358, 11.5, DIM);
}

export function drawPause(g, w, h) {
  g.fillStyle = 'rgba(4, 10, 18, 0.45)';
  g.fillRect(0, 0, w, h);
  const bw = 420, bh = 300;
  glass(g, (w - bw) / 2, (h - bh) / 2, bw, bh, 18);
  text(g, 'PAUSED', w / 2, h / 2 - 96, 34, CREAM, 'center', 900, 4);
  const rows = [
    ['P / Esc', 'resume'],
    ['R', 'restart sortie'],
    ['C', 'chase / cockpit'],
    ['I', 'invert pitch'],
    ['M', 'mute'],
    ['Q', 'quit to board (hold)'],
  ];
  rows.forEach(([k, v], i) => {
    text(g, k, w / 2 - 90, h / 2 - 48 + i * 26, 14, AMBER, 'right', 700);
    text(g, v, w / 2 - 70, h / 2 - 48 + i * 26, 14, INK, 'left');
  });
}

export function drawDebrief(g, w, h, sortie, s, result, gradeInfo, isBest, time) {
  g.fillStyle = 'rgba(4, 10, 18, 0.38)';
  g.fillRect(0, 0, w, h);
  const bw = Math.min(640, w - 48);
  const bh = 470;
  const bx = (w - bw) / 2, by = (h - bh) / 2;
  glass(g, bx, by, bw, bh, 20);
  text(g, s.crashed ? 'SORTIE REPORT — LOST' : 'SORTIE REPORT', w / 2, by + 40, 12, AMBER, 'center', 700, 5);
  text(g, sortie.mission.name, w / 2, by + 76, 34, CREAM, 'center', 900);
  if (s.touchdown) text(g, s.touchdown.verdict, w / 2, by + 108, 14, INK);
  else if (s.crashReason) text(g, s.crashReason, w / 2, by + 108, 14, '#ff9a8a');

  // Ledger lines.
  let y = by + 142;
  for (const [labelText, value, points] of result.lines) {
    text(g, labelText, bx + 56, y, 14.5, INK, 'left');
    text(g, value, bx + bw - 150, y, 14.5, DIM, 'right');
    text(g, (points >= 0 ? '+' : '') + points, bx + bw - 56, y, 14.5,
      points >= 0 ? '#7dff9a' : '#ff9a8a', 'right', 700);
    y += 27;
  }
  g.strokeStyle = 'rgba(255,184,77,0.5)';
  g.beginPath();
  g.moveTo(bx + 56, y - 8); g.lineTo(bx + bw - 56, y - 8);
  g.stroke();
  text(g, 'TOTAL', bx + 56, y + 18, 17, CREAM, 'left', 900);
  text(g, String(result.score), bx + bw - 56, y + 18, 26, '#ffe9b0', 'right', 900);
  if (isBest) text(g, '★ NEW BEST ★', w / 2, y + 48, 13, '#7dff9a', 'center', 800);

  // Grade stamp, rotated like a postmark.
  g.save();
  g.translate(bx + bw - 108, by + 118);
  g.rotate(-0.16);
  g.strokeStyle = gradeInfo.grade === 'S' ? '#ffd24d' : 'rgba(255,184,77,0.85)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(0, 0, 46, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  g.arc(0, 0, 38, 0, Math.PI * 2);
  g.lineWidth = 1.2;
  g.stroke();
  text(g, gradeInfo.grade, 0, -6, 40, '#ffe9b0', 'center', 900);
  text(g, gradeInfo.medal || 'AIR MAIL', 0, 24, 10, AMBER, 'center', 800, 2);
  g.restore();
  text(g, gradeInfo.title, w / 2, by + bh - 66, 16, CREAM, 'center', 700);
  const pulse = 0.72 + 0.28 * Math.sin(time * 4);
  g.globalAlpha = pulse;
  text(g, 'ENTER — BOARD    R — FLY IT AGAIN', w / 2, by + bh - 34, 14, AMBER, 'center', 800);
  g.globalAlpha = 1;
}

export function drawCountdownHint(g, w, h, s, sortie) {
  if (sortie.started || s.crashed) return;
  if (s.onGround && s.speed < 2) {
    text(g, 'Hold SHIFT for full throttle — rotate with ↓ at 55 knots',
      w / 2, h - 128, 16, '#ffe9b0', 'center', 700);
  } else if (s.onGround) {
    text(g, Math.round(s.speed * 1.94384) + ' knots…', w / 2, h - 128, 16, '#ffe9b0', 'center', 700);
  }
}
