// 부품 아이콘 (화면 아래 줄, O키 투시 목록). 직접 그린 단순 도형 SVG, 색은 currentColor.
const svg = (body) => `<svg viewBox="0 0 32 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const track = (letter) => svg(
  `<rect x="2.5" y="8" width="27" height="10" rx="5"/>` +
  `<circle cx="8" cy="13" r="2.2"/><circle cx="16" cy="13" r="2.2"/><circle cx="24" cy="13" r="2.2"/>` +
  `<text x="16" y="6" font-size="6.5" text-anchor="middle" fill="currentColor" stroke="none" font-family="sans-serif" font-weight="700">${letter}</text>`,
);

export const PART_ICONS = {
  // 엔진: 블록 + 실린더 + 배기
  engine: svg(
    `<rect x="5" y="9" width="18" height="11" rx="1.5"/><path d="M9 9V5h3v4M15 9V5h3v4"/>` +
    `<path d="M23 12h4v5h-4"/><path d="M5 14H2.5"/>`,
  ),
  trackL: track('L'),
  trackR: track('R'),
  // 포신: 긴 관 + 포구 제동기
  barrel: svg(`<path d="M3 12h19"/><rect x="22" y="9.5" width="5" height="5" rx="1"/><path d="M3 9.5v5"/><path d="M7 10.5h13M7 13.5h13" stroke-width="1"/>`),
  // 조준기: 둥근 렌즈 + 십자
  sight: svg(`<circle cx="16" cy="12" r="8"/><path d="M16 5v14M9 12h14" stroke-width="1.2"/>`),
  // 관측창: 눈
  vision: svg(`<path d="M3 12c3.5-5 8-7.5 13-7.5S25.5 7 29 12c-3.5 5-8 7.5-13 7.5S6.5 17 3 12z"/><circle cx="16" cy="12" r="3.4"/>`),
  // 무전기: 상자 + 안테나
  radio: svg(`<rect x="6" y="10" width="20" height="11" rx="1.5"/><path d="M21 10L25 2.5"/><circle cx="12" cy="15.5" r="2.4"/><path d="M18 14h5M18 17h5" stroke-width="1.2"/>`),
};
