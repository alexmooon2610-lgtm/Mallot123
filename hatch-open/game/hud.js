// 화면 표시(HUD). DOM만 다룬다. 글자는 모두 textContent로 넣는다.
import { ZONE_LABEL, RESULT_LABEL, INTERNAL_LABEL } from '../logic/armor.js';
import { ZONES } from '../logic/liner.js';
import { SHELLS } from '../data/tanks.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.log = $('log');
    this.banner = $('banner');
    this.gunMark = $('gunmark');
    this.crosshair = $('crosshair');
    this.sightFrame = $('sight');
    this.blackout = $('blackout');
  }

  // 화면 맨 위: 양쪽 참가 전차 (차종만, 이름은 숨김)
  roster(tanks) {
    const make = (team) => {
      const el = $(team === 'ally' ? 'roster-ally' : 'roster-enemy');
      el.replaceChildren();
      for (const t of tanks.filter((x) => x.team === team)) {
        const chip = document.createElement('span');
        chip.className = 'chip' + (t.alive ? '' : ' out') + (t.isCommand ? ' cmd' : '');
        chip.textContent = t.data.cls;
        chip.title = t.isCommand ? '지휘차' : '';
        el.append(chip);
      }
    };
    make('ally');
    make('enemy');
  }

  status(tank) {
    $('tank-name').textContent = tank.data.name;
    const speed = Math.abs(tank.speed) * 3.6;
    $('speed').textContent = `${speed.toFixed(0)} km/h`;
    for (const z of ZONES) {
      const v = tank.liner.zones[z] / tank.liner.max;
      const bar = $('liner-' + z);
      bar.style.width = `${(v * 100).toFixed(0)}%`;
      bar.parentElement.classList.toggle('low', v < 0.35);
    }
    $('track-state').textContent = tank.mobile ? '궤도 정상' : '궤도 끊어짐';
    $('track-state').classList.toggle('bad', !tank.mobile);

    const ammo = $('ammo-now');
    if (tank.loadedType) {
      ammo.textContent = `장전됨 · ${SHELLS[tank.loadedType].label}`;
    } else {
      ammo.textContent = `장전 중 · ${SHELLS[tank.loadingType].label}  ${tank.reloadLeft.toFixed(1)}초`;
    }
    $('ammo-next').textContent = `다음 탄: ${SHELLS[tank.nextType].label}`;
    const p = tank.loadedType ? 1 : 1 - tank.reloadLeft / tank.data.gun.reloadSec;
    $('reload-bar').style.width = `${(p * 100).toFixed(0)}%`;
    this.crosshair.classList.toggle('ready', !!tank.loadedType);
  }

  // 포가 실제로 가리키는 곳 (화면 좌표). null이면 숨김.
  gunMarker(screen, wantMode = false) {
    this.gunMark.classList.toggle('want', wantMode);
    if (!screen) { this.gunMark.style.display = 'none'; return; }
    this.gunMark.style.display = 'block';
    this.gunMark.style.left = `${screen.x}px`;
    this.gunMark.style.top = `${screen.y}px`;
  }

  setSight(on) {
    this.sightFrame.style.display = on ? 'block' : 'none';
    document.body.classList.toggle('sight-on', on);
  }

  hitReport(r) {
    const tankName = r.tank.data.name;
    let text, cls;
    if (r.result === 'module') {
      text = `${tankName} · ${r.module}`;
      cls = 'module';
    } else {
      const where = r.part === 'mantlet' ? '포방패' : r.part === 'gear' ? `주행장치(차체 ${ZONE_LABEL[r.zone]})` : `${r.part === 'turret' ? '포탑' : '차체'} ${ZONE_LABEL[r.zone]}`;
      text = `${RESULT_LABEL[r.result]}! ${tankName} ${where} · 입사각 ${r.angleDeg.toFixed(0)}° · 유효 장갑 ${r.effective.toFixed(0)}mm / 관통력 ${r.pen}mm`;
      if (r.result === 'pen') text += ` · 라이너 −${r.damage}${r.mult > 1 ? ` (취약화 ×${r.mult})` : ''}`;
      if (r.internal) text += ` · 내부 명중: ${r.internal.map((p) => INTERNAL_LABEL[p] || p).join('·')}`;
      cls = r.result;
    }
    if (r.module && r.result !== 'module') this.toast(`${tankName} · ${r.module}`, 'module');
    this.toast(text, cls);
    if (r.whiteFlag) this.toast(`${tankName} 백기!`, 'flag');
  }

  toast(text, cls = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + cls;
    d.textContent = text;
    this.log.prepend(d);
    while (this.log.children.length > 5) this.log.lastChild.remove();
    setTimeout(() => d.classList.add('fade'), 4500);
    setTimeout(() => d.remove(), 5200);
  }

  // 내 전차가 맞았을 때 (0.1.0): 붉은 번쩍임 + 기록
  hitTaken(r) {
    const flash = $('hitflash');
    flash.classList.remove('on', 'soft');
    void flash.offsetWidth; // 애니메이션 다시 시작
    flash.classList.add(r.result === 'pen' || r.result === 'module' ? 'on' : 'soft');
    let text;
    if (r.result === 'module') text = `피격! ${r.module}`;
    else {
      const where = r.part === 'mantlet' ? '포방패' : r.part === 'gear' ? `주행장치(차체 ${ZONE_LABEL[r.zone]})` : `${r.part === 'turret' ? '포탑' : '차체'} ${ZONE_LABEL[r.zone]}`;
      text = `피격! ${where} · ${RESULT_LABEL[r.result]}`;
      if (r.result === 'pen') text += ` · 라이너 −${r.damage}${r.mult > 1 ? ` (취약화 ×${r.mult})` : ''}`;
      if (r.internal) text += ` · 내부: ${r.internal.map((p) => INTERNAL_LABEL[p] || p).join('·')}`;
      if (r.module) this.toast(`피격! ${r.module}`, 'hurt');
    }
    this.toast(text, 'hurt');
  }

  showBanner(text, sub = '') {
    this.banner.replaceChildren();
    const main = document.createElement('div');
    main.textContent = text;
    this.banner.append(main);
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      this.banner.append(s);
    }
    this.banner.style.display = 'block';
  }
}
