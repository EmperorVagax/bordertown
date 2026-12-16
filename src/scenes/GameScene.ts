import Phaser from 'phaser';
import { WORLD_W, WORLD_H } from '../config';
import { newStamina, stepStamina, STAMINA } from '../sim/stamina';
import { createUnits, orderMove, orderMoveFacing, formationSpots, orderBoard, orderUnload, updateUnits, isVehicle, isControllable, onMap, freeSeats, type Unit } from '../sim/units';
import { renderTerrain, renderPersonSprite, renderPersonLyingSprite, renderVehicleSprite, renderCarSprite, renderVanSprite, EXHAUST } from '../world/terrain';
import { TYPES } from '../sim/templates';
import { forgeries } from '../sim/papers';
import { createCheckpoint, updateCheckpoint, decide, awaitingDecision, checkProgress, toggleCheckpoint, hitBooth, travellerById, sendHome, newWatchList, rightCall, FOOT_GATE, type Checkpoint } from '../sim/checkpoint';
import { onWatchList } from '../sim/manualChecks';
import { personHtml, itemsHtml } from '../ui/personPanel';
import { talkHtml } from '../ui/conversation';
import { createTraffic, updateTraffic, carById, carStatus, searchSpot, finishSearch, SEARCH_SPOTS, spotInfo, STOP_ZONE, type SpotId, type Traffic } from '../sim/traffic';
import { createBarrier, updateBarrier, reach as barrierReach, PIVOT, ARM_LEN, type Barrier } from '../sim/barrier';
import { createRoadGate, updateRoadGate, toggleRoadGate, hitRoadGate, RAIL, PANEL_LEN, type RoadGate } from '../sim/roadGate';
import { TS, BOOTH_X, BOOTH_Y } from '../config';
import { View } from '../input/view';
import { Controls } from '../input/controls';
import { Hud } from '../ui/hud';
import { createCombat, orderAttack, cancelAttack, forgetPost, updateCombat, setReady, readyState, setStance, stanceOf, setForce, forceOf, weaponDef } from '../combat/combat';
import { STANCES, STANCE_IDS, type StanceId } from '../combat/stances';
import type { SoldierState } from '../ui/hud';
import { weaponOf } from '../combat/weapons';
import { CombatLayer } from './CombatLayer';
import { registerCover } from '../combat/lineOfFire';
import { createEconomy, onTransaction, tickEconomy, transact, formatMoney } from '../economy/economy';
import { PRICES, travellerAdmitted, carAdmitted, contrabandSeized, smugglerThrough, forgerCaught, forgerMissed, wrongDeport, wrongDeny } from '../economy/income';
import { Music } from '../audio/music';
import { Sfx } from '../audio/sfx';
import { PaperChecks, PAPER } from '../audio/paperSound';
import { createClimbers, updateClimbers, type Climbers } from '../sim/climbers';
import { ClimbLayer } from '../climb/ClimbLayer';
import { DebugMenu } from '../debug/debugMenu';
import { newDebugFlags } from '../debug/actions';
import { createPrison, cellDoorLine, cellAt, cellOf, cellRect, inPrison } from '../prison/prison';
import { buildCell, buildBlocked, CELL_COST } from '../prison/build';
import { createLife, updateLife } from '../prison/life';
import { DOWNED_ACTIONS, CELL_ACTIONS, actionsFor, type CaptiveAction } from '../prison/actions';
import { RadialMenu } from '../ui/radialMenu';
import { PauseMenu } from '../ui/pauseMenu';
import { MainMenu } from '../ui/mainMenu';
import { ShiftUi } from '../ui/shiftUi';
import { pageLines } from '../campaign/newspaper';
import { OPENING_STORY, Tutorial, type TutorialSignal } from '../campaign/tutorial';
import { automationFrom } from '../campaign/upgrades';
import { Campaign } from '../campaign/campaign';
import { ruleRefuses } from '../campaign/ruleCards';
import { newTrafficOn, vehiclesForDay, TRAFFIC_UNLOCKS, UPGRADES } from '../content';
import { MetersUi } from '../ui/metersUi';
import { earlyCloseFine, shiftOvertime, shiftRemaining } from '../campaign/shift';
import { closeBorder, resetDay, recordHomes, visitorsAbout, DAY_CYCLE, type Home } from '../sim/dayCycle';
import { createMissionLog, startNextMission, recordMissionEvent, missionLines, type MissionDef } from '../sim/missions';
import { createTown, lotAt, buildGarage, buyJeep, garageBlocked, jeepBlocked, PRICES_TOWN, type Lot } from '../town/lots';
import { renderGarage } from '../town/art';
import { HIRES, hire, hireBlocked, hitHq, hqCenter } from '../sim/hiring';
import { createStaffGate, updateStaffGate, STAFF_GATE } from '../world/staffGate';
import { createDetention, updateDetention, jobFor, redirectable } from '../prison/detention';
import { MoneyLayer } from './MoneyLayer';
import { createIdle, updateIdle, idleTurn } from '../idle/idle';
import { IdleLayer } from '../idle/IdleLayer';
import { createBlood, dryBlood } from '../combat/blood';
import { createCleanup, callCleanup, cleanupBlocked, updateCleanup, sweepSwing, type CleanupEvent } from '../cleanup/cleanup';
import { CleanupLayer } from '../cleanup/CleanupLayer';
import { VAN } from '../cleanup/van';

export const DPR = Math.min(window.devicePixelRatio || 1, 2);
const TERRAIN_SCALE = 1.5;
const SPRITE_SCALE = 3;

interface Dust { x: number; y: number; vx: number; vy: number; t: number; life: number; r0: number }
const MAX_DUST = 400;
interface Smoke { x: number; y: number; vx: number; vy: number; t: number; life: number; r0: number; a0: number }
const MAX_SMOKE = 300;

export class GameScene extends Phaser.Scene {
  units: Unit[] = createUnits();
  checkpoint: Checkpoint = createCheckpoint(this.units, { judge: 'player' });
  barrier: Barrier = createBarrier(false, false); // automatic boom: down, lifts by itself for whatever is let through
  roadGate: RoadGate = createRoadGate(true);      // the player's sliding gate across the road, starts open
  climbers: Climbers = createClimbers();          // wall climbers (debug events only)
  debugFlags = newDebugFlags();                   // debug menu switches
  private climbLayer!: ClimbLayer;
  traffic: Traffic = createTraffic(this.units, { kinds: vehiclesForDay(1) }); // vehicles at the road checkpoint; which kinds come is set each day
  private searchCarId: number | null = null; private lastSearchCar: number | null = null; // car waiting for / being searched
  private awaitingId: number | null = null; // traveller at the booth waiting for the player's call
  private inspecting: number | null = null; // traveller shown in the info panel
  private watchFor: number | null = null;   // whose passport window has the watch list open
  private radial!: RadialMenu;
  private pause!: PauseMenu;
  campaign!: Campaign;            // day counter, shift clock and end-of-shift report
  private shiftUi!: ShiftUi;
  private tutorial = new Tutorial();   // guided first shift, then the road steps on day 6
  private tutMismatch = false;
  private streakMult = 1;              // the streak's pay multiplier, for its toasts         // the tutorial wants the next traveller's photo not to match
  private closingT: number | null = null; // s since the clock ran out and the border shut, null while open
  private homes = new Map<number, Home>(); // where each resident starts the day (see dayCycle.ts)
  private missions = createMissionLog();
  private radialFor: { id: number; list: CaptiveAction[]; sig: string } | null = null; // who the radial menu is open on
  view = new View();
  controls!: Controls;
  hud!: Hud;
  private sprites = new Map<number, Phaser.GameObjects.Image>();
  private below!: Phaser.GameObjects.Graphics;
  private above!: Phaser.GameObjects.Graphics;
  private markers: { x: number; y: number; t: number }[] = [];
  private dust: Dust[] = [];
  private smoke: Smoke[] = [];
  private exhaustT = new Map<number, number>(); // per vehicle: time until the next wisp
  private hudTimer = 0;
  private clearedFx: { x: number; y: number; t: number; ok: boolean }[] = []; // green tick (let through) or red cross (denied)
  combat = createCombat(this.units);
  private combatLayer!: CombatLayer;
  economy = createEconomy();
  town = createTown();
  detention = createDetention(createPrison());
  staffGate = createStaffGate();
  life = createLife();            // what prisoners get up to in their cells
  private knockedOutBy = new Map<number, number>(); // prisoner id -> who knocked them out (they take them in)
  private moneyLayer!: MoneyLayer;
  idle = createIdle();
  private idleLayer!: IdleLayer;
  blood = createBlood();          // blood on the ground: combat splashes it, the cleanup crew sweeps it
  cleanup = createCleanup();
  private cleanupLayer!: CleanupLayer;
  private coarse = false;         // a touch screen (no mouse pointer to preview with)

  paper!: PaperChecks;            // quiet paper rustle while papers are checked
  sfx!: Sfx;                      // positional gunshots
  private gateSeen = { barrier: false, road: false }; // last open/closed state heard, so a swing makes one sound
  music!: Music;                  // looping background track (pause()/resume() for menus)

  constructor() { super('game'); }

  preload() { Music.load(this); Sfx.load(this); }

  create() {
    this.music = new Music(this);
    this.sfx = new Sfx(this, () => this.music.muted);
    this.paper = new PaperChecks((id, onEnd) => {
      const insp = this.units.find(u => u.id === this.checkpoint.inspectorId), off = this.units.find(u => u.id === this.traffic.officerId);
      const who = this.traffic.cars.some(c => c.id === id) ? off : insp; // a driver's papers: the road officer; a walker's: the booth inspector
      return who ? this.sfx.playPaperAt(who.x, who.y, PAPER.volume, onEnd) : null;
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.paper.stopAll());
    const tap = (e: Event) => { if ((e.target as HTMLElement | null)?.closest?.('button')) this.sfx.play('tap'); };
    document.addEventListener('click', tap);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => document.removeEventListener('click', tap));
    this.gateSeen = { barrier: this.barrier.open, road: this.roadGate.open };
    this.music.start();           // plays once the browser unlocks audio (first tap or key)
    this.input.keyboard?.on('keydown-M', () => this.music.toggleMute());
    const terrain = renderTerrain(TERRAIN_SCALE);
    this.textures.addCanvas('terrain', terrain);
    for (const [key, t] of Object.entries(TYPES))
      this.textures.addCanvas(key, t.sprite.kind === 'person'  // armed types carry a separate weapon sprite (CombatLayer)
        ? renderPersonSprite(weaponOf(key as keyof typeof TYPES) ? { ...t.sprite.palette, gear: null } : t.sprite.palette, SPRITE_SCALE)
        : t.sprite.look === 'car' ? renderCarSprite(t.sprite.paint ?? '#888', SPRITE_SCALE)
        : t.sprite.look === 'van' ? renderVanSprite(SPRITE_SCALE, t.sprite.paint) : renderVehicleSprite(SPRITE_SCALE));
    for (const [key, t] of Object.entries(TYPES))   // the dead and knocked out lie flat (CombatLayer swaps them in)
      if (t.sprite.kind === 'person') this.textures.addCanvas(`${key}-lying`, renderPersonLyingSprite({ ...t.sprite.palette, gear: null }, SPRITE_SCALE));
    this.add.image(0, 0, 'terrain').setOrigin(0, 0).setScale(WORLD_W / terrain.width, WORLD_H / terrain.height).setDepth(0);
    this.below = this.add.graphics().setDepth(1);
    this.above = this.add.graphics().setDepth(100);
    this.syncSprites();

    const cam = this.cameras.main;
    cam.setOrigin(0, 0);
    this.view.resize(this.scale.width, this.scale.height);
    this.view.maxZoom = 2.5 * DPR;
    this.view.zoom = 1.15 * DPR;
    const mine = this.units.filter(isControllable);
    const cx = mine.reduce((a, u) => a + u.x, 0) / mine.length;
    const cy = mine.reduce((a, u) => a + u.y, 0) / mine.length;
    this.view.centerOn(cx, cy - 60);

    this.hud = new Hud();
    this.shiftUi = new ShiftUi();
    this.controls = new Controls(this, this.view, this.units, this.hud, (x, y) => this.command(x, y), DPR,
      v => this.board(v), () => this.exitVehicles(), this.combat, t => this.attack(t), () => cancelAttack(this.combat, this.units.filter(u => u.selected)),
      (x, y, pad) => this.pickTraveller(x, y, pad) ?? (hitRoadGate(this.roadGate, x, y, pad) ? 'barrier' : hitBooth(x, y, pad) ? 'booth' : null)
        ?? (cellAt(this.detention.prison, x, y) ? `cell:${cellAt(this.detention.prison, x, y)!.index}` : null)
        ?? (hitHq(x, y) ? 'hq' : null)
        ?? (inPrison(this.detention.prison.layout, x, y) ? 'prison' : null)
        ?? (lotAt(this.town, x, y) ? `lot:${lotAt(this.town, x, y)!.index}` : null),
      name => (name === 'barrier' ? this.toggleGate() : name === 'booth' ? this.toggleBooth() : name === 'hq' ? this.openHq()
        : name === 'prison' ? this.openPrisonMenu()
        : name.startsWith('cell:') ? this.openCell(Number(name.split(':')[1]))
        : name.startsWith('lot:') ? this.openLot(this.town.lots[Number(name.split(':')[1])])
        : this.inspectPerson(Number(name.split(':')[1]))),
      () => this.toggleReady(), () => this.cycleStance(), () => this.toggleForce());
    this.hud.onForce = () => this.toggleForce();
    this.hud.onStance = s => this.setStance(s);
    this.hud.onGate = () => this.toggleGate();
    this.hud.onApprove = () => this.judge(true); this.hud.onDeny = () => this.judge(false);
    this.hud.onSearchSpot = id => { const c = this.traffic.cars.find(x => x.phase === 'search'); if (c) searchSpot(this.traffic, c.id, id as SpotId); };
    this.hud.onSearchDone = () => { const c = this.traffic.cars.find(x => x.phase === 'search'); if (c) { finishSearch(this.traffic, c.id); this.inspecting = null; } };
    this.hud.onWatchList = () => { this.watchFor = this.watchFor === this.inspecting ? null : this.inspecting; };
    this.hud.onPersonClose = () => { this.inspecting = null; this.radial.close(); };
    this.controls.onTapAway = () => { this.inspecting = null; this.radial.close(); }; // tap elsewhere: let go of what you were looking at
    this.controls.onSprint = (x, y) => this.commandSprint(x, y); // double tap / double right click: sprint there
    this.controls.onFace = (x, y, ang) => this.commandFacing(x, y, ang); // hold + drag: move there and face the drag
    this.radial = new RadialMenu(m => this.hud.toast(m));
    this.radial.onClose = () => { this.radialFor = null; };
    this.pause = new PauseMenu(() => this.radial.open || !!this.controls.placing || this.shiftUi.open, this.music);
    this.music.onMuteChange = () => this.sfx.updateMaster();
    this.pause.onChange = p => { // freeze timers and tweens too; update() skips the sim while paused
      this.time.paused = p;
      if (p) this.sfx.pause(); else this.sfx.resume();
      if (p) this.tweens.pauseAll(); else this.tweens.resumeAll();
    };
    // title screen: hold the sim (without the Pause overlay) until New Game
    this.pause.locked = true; this.pause.set(true, false);
    new MainMenu(this.music, () => { this.pause.locked = false; this.pause.set(false, false);
      this.announceMission(startNextMission(this.missions), 'brief'); // first order waits for New Game
      if (this.campaign.day === 1) OPENING_STORY.forEach((lines, i) => this.hud.popup.show({ id: `story:${i}`, lines, tone: 'amber' }));
      else this.tutorial.skipTo(this.campaign.day);
      this.campaign.begin(); // day 1's shift clock starts now
    });
    this.hud.setGate(!this.roadGate.open);
    this.hud.setFunds(this.economy.funds);
    onTransaction(this.economy, tx => { this.hud.setFunds(tx.balance, tx.amount); if (tx.amount) this.sfx.play(tx.amount > 0 ? 'coin' : 'loss'); });
    this.moneyLayer = new MoneyLayer(this, this.economy);
    this.campaign = new Campaign(this.economy);
    this.campaign.bus.on('dayStarted', e => { this.traffic.opts.kinds = vehiclesForDay(e.day); newWatchList(this.checkpoint); });
    const metersUi = new MetersUi();
    metersUi.set(this.campaign.meters);
    this.campaign.bus.on('metersChanged', e => metersUi.set(e.meters, e.change));
    this.campaign.bus.on('eventTriggered', e => this.hud.toast(`${e.title}: ${e.text}`, 6000));
    this.campaign.bus.on('newspaper', p => this.hud.popup.show({ id: `paper:${p.day}`, lines: pageLines(p), tone: 'amber' }));
    this.campaign.bus.on('medalAwarded', m => this.hud.popup.show({ id: `medal:${m.id}`, lines: ['MEDAL AWARDED', m.title, m.text], tone: 'amber' }));
    this.campaign.bus.on('ruleCardDrawn', e => this.hud.popup.show({ id: `rule:${e.day}`, lines: [`DAY ${e.day}: TODAY'S RULE`, e.title, e.text], tone: 'amber' }));
    this.shiftUi.getShop = () => this.campaign.shop();
    this.shiftUi.onBuy = id => {
      const why = this.campaign.buyUpgrade(id);
      if (why === null) this.hud.toast(`${UPGRADES.find(u => u.id === id)?.title ?? 'Upgrade'} installed.`);
      return why === null;
    };
    this.campaign.bus.on('streakChanged', e => {
      if (e.broken && e.count === 0 && this.streakMult > 1) this.hud.toast('Streak lost: the pay multiplier is back to x1.', 2500);
      else if (e.mult > this.streakMult) this.hud.toast(`${e.count} correct in a row: pay x${e.mult}.`, 2500);
      this.streakMult = e.mult;
    });
    this.campaign.bus.on('shiftStarted', () => { this.streakMult = 1; });
    this.campaign.bus.on('bribeOffered', e => this.shiftUi.ask('A bribe', [
      `A traveller slides an envelope with $${e.amount} across the counter and looks away.`,
      'Taking it costs Integrity. When Integrity runs out, the ministry catches you.',
    ], [['Hand it back', () => this.campaign.answerBribe(false)], [`Take the $${e.amount}`, () => this.campaign.answerBribe(true), true]]));
    this.campaign.bus.on('bribeAnswered', e => this.hud.toast(e.taken ? `You pocket the envelope. Integrity ${e.integrity}.` : 'You hand the envelope back. Word gets around.', 3500));
    this.campaign.bus.on('automationChanged', e => {
      this.checkpoint.automated = new Set(e.checks);
      if (e.down && automationFrom(this.campaign.state.upgrades).size) this.hud.toast('The machines are down: check photos, dates and the watch list by hand.', 5000);
    });
    this.shiftUi.onRestart = () => location.reload(); // the run is over: a fresh page is a fresh campaign
    this.shiftUi.onEnd = () => { const r = this.campaign.endShift(); if (r) { this.tutSignal('shiftEnded'); this.shiftUi.showReport(r); } };
    this.shiftUi.onNext = () => {
      this.campaign.nextDay(); this.closingT = null;
      this.startNewDay();
      const fresh = newTrafficOn(this.campaign.day).length ? TRAFFIC_UNLOCKS.find(u => u.day === this.campaign.day)?.note : undefined;
      this.hud.toast(`Day ${this.campaign.day}: the crossing is open.${fresh ? ` New today: ${fresh.toLowerCase()}.` : ''} Tap the clock to end the shift.`);
    };
    this.idleLayer = new IdleLayer(this, this.idle);
    this.combatLayer = new CombatLayer(this, this.combat, id => this.sprites.get(id), this.blood);
    this.cleanupLayer = new CleanupLayer(this, this.cleanup);
    this.climbLayer = new ClimbLayer(this, this.climbers);
    this.hud.onCleanup = () => this.toggleCleanupPlacing();
    this.controls.onCancelPlacing = () => this.stopCleanupPlacing('Cleanup crew not called.');
    this.hud.setCleanup('ready');
    // the barrier arm is cover only while it lies across the road (COVER.barrier decides if it stops bullets)
    registerCover('barrier', () => this.barrier.k > 0.5 ? [] :
      [{ kind: 'barrier', rect: { x0: PIVOT.x, y0: PIVOT.y - 2, x1: PIVOT.x + barrierReach(this.barrier), y1: PIVOT.y + 2 } }]);
    // so is the sliding gate's panel, wherever it is on its rail
    registerCover('roadgate', () => [{ kind: 'barrier', rect: { x0: RAIL.x0 + PANEL_LEN * this.roadGate.k, y0: RAIL.y - 3, x1: RAIL.x1 + PANEL_LEN * this.roadGate.k, y1: RAIL.y + 3 } }]);
    this.scale.on('resize', (s: Phaser.Structs.Size) => this.view.resize(s.width, s.height));

    const coarse = this.coarse = window.matchMedia('(pointer: coarse)').matches;
    this.hud.toast(coarse
      ? 'Tap a ranger, then tap the ground to move or an enemy to attack. Tap a ruin to build a garage. Drag to pan, pinch to zoom.'
      : 'Click/drag to select, right-click to move (on a jeep: get in, on an enemy: attack), E to get out. Click a ruin to build a garage.', 5500);

    new DebugMenu(() => ({ economy: this.economy, checkpoint: this.checkpoint, traffic: this.traffic, units: this.units, climbers: this.climbers, flags: this.debugFlags }), m => this.hud.toast(m));

    const self = this;
    // handle for automated tests / debugging
    (window as unknown as { __game: unknown }).__game = { scene: this, units: this.units, checkpoint: this.checkpoint, barrier: this.barrier, roadGate: this.roadGate, traffic: this.traffic, combat: this.combat, detention: this.detention, economy: this.economy, campaign: this.campaign, town: this.town, cleanup: this.cleanup, blood: this.blood, transact: (amount: number, at?: { x: number; y: number }) => transact(this.economy, amount, 'adjustment', { at }), view: this.view, DPR, TYPES, get dustCount() { return self.dust.length; }, get smokeCount() { return self.smoke.length; }, get floaterCount() { return self.moneyLayer.count; } };
  }

  /** Sprites for units that arrived, and none left over for units that left the map for good. */
  private syncSprites() {
    recordHomes(this.homes, this.units);
    for (const u of this.units) if (!this.sprites.has(u.id))
      this.sprites.set(u.id, this.add.image(u.x, u.y, u.type).setScale(1 / SPRITE_SCALE).setDepth(2));
    if (this.sprites.size > this.units.length) {
      const live = new Set(this.units.map(u => u.id));
      for (const [id, s] of this.sprites) if (!live.has(id)) { s.destroy(); this.sprites.delete(id); }
    }
  }

  /** A traveller under world point (x, y), as a fixture name 'traveller:<id>'. */
  private pickTraveller(x: number, y: number, pad: number): string | null {
    let best: string | null = null, bd = Infinity;
    for (const u of this.units) {
      const isCar = u.role === 'motorist' && isVehicle(u);
      if (u.role !== 'traveller' && !isCar) continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d <= u.r + pad && d < bd) { bd = d; best = `traveller:${u.id}`; } // a car opens its driver's papers
    }
    return best;
  }

  /** Open the info panel on a traveller (tap the same one again to close it). */
  private inspectPerson(id: number) {
    const u = this.units.find(x => x.id === id);
    if (u?.captive === 'jailed') { const c = cellOf(this.detention.prison, id); if (c) { this.openCell(c.index); return; } }
    this.inspecting = this.inspecting === id ? null : id;
    // someone knocked out on the ground: what to do with them
    if (this.inspecting !== null && u && this.onTheGround(u)) this.openRadial(u, DOWNED_ACTIONS);
    else this.radial.close();
  }

  /** Knocked out (or being led off in cuffs) and not yet inside the prison: the player can still choose. */
  private onTheGround(u: Unit): boolean {
    const j = jobFor(this.detention, u.id);
    return !!u.down && u.captive !== 'jailed' && (!j || redirectable(j));
  }

  /** Tap a prison cell: who is inside, and what can be done with them. */
  private openCell(i: number) {
    const id = this.detention.prison.cells[i]?.occupant;
    const u = id == null ? undefined : this.units.find(x => x.id === id);
    if (!u) return;
    if (this.radialFor?.id === u.id) { this.radial.close(); this.inspecting = null; return; }
    this.inspecting = travellerById(this.checkpoint, u.id) ? u.id : null;
    if (!this.inspecting) this.hud.toast(`${TYPES[u.type].name}, held in cell ${i + 1}.`);
    this.openRadial(u, CELL_ACTIONS);
  }

  /** Tap a ruined lot: build a garage on it; tap a garage: buy a jeep there. */
  private openLot(lot: Lot) {
    this.inspecting = null;
    const s = this.view.toScreen((lot.b.x + lot.b.w / 2) * TS, (lot.b.y + lot.b.h / 2) * TS);
    const opt = lot.garage
      ? { id: 'jeep', label: `Buy jeep $${PRICES_TOWN.jeep}`, icon: '🚙', blocked: jeepBlocked(this.economy, lot, this.units),
          pick: () => { const r = buyJeep(this.economy, lot, this.units); if (r.jeep) this.syncSprites(); this.hud.toast(r.msg); } }
      : { id: 'garage', label: `Build garage $${PRICES_TOWN.garage}`, icon: '🔧', blocked: garageBlocked(this.economy, lot),
          pick: () => { const msg = buildGarage(this.economy, lot); if (lot.garage) this.drawGarage(lot); this.hud.toast(msg); } };
    this.radial.show(`lot:${lot.index}`, s.x / DPR, s.y / DPR, lot.garage ? 'Garage' : 'Ruin', [opt]);
  }

  /** Put the new garage's roof over the ruin's rubble. */
  private drawGarage(lot: Lot) {
    const key = `garage-${lot.index}`;
    if (!this.textures.exists(key)) this.textures.addCanvas(key, renderGarage(lot.b, TERRAIN_SCALE, lot.b.y < 30));
    this.add.image(lot.b.x * TS, lot.b.y * TS, key).setOrigin(0, 0).setScale(1 / TERRAIN_SCALE).setDepth(0.5);
  }

  /** Tap the prison (not a prisoner): build another cell. */
  private openPrisonMenu() {
    if (this.radial.key === 'prison') { this.radial.close(); return; }
    this.inspecting = null;
    const p = this.detention.prison, L = p.layout;
    const s = this.view.toScreen((L.x + L.w / 2) * TS, (L.y + L.h / 2) * TS);
    this.radial.show('prison', s.x / DPR, s.y / DPR, `Prison: ${p.cells.length}/${L.maxCells} cells`, [{
      id: 'buildCell', label: `Build cell ${formatMoney(CELL_COST)}`, icon: '🧱', blocked: buildBlocked(p, this.economy),
      pick: () => { const why = buildCell(p, this.economy); this.hud.toast(why ?? `Cell ${p.cells.length} built.`); },
    }]);
  }

  /** Where someone is held, for the info panel (undefined when they are free). */
  private custody(id: number): { text: string; tone: 'bad' } | undefined {
    const u = this.units.find(x => x.id === id), j = jobFor(this.detention, id);
    const bad = (text: string) => ({ text, tone: 'bad' as const });
    if (!u) return undefined;
    if (j) return bad(j.kind === 'deport' ? 'Being deported: taken north of the wall' : 'Being taken to prison');
    if (u.captive === 'jailed') return bad(`In prison, cell ${(cellOf(this.detention.prison, id)?.index ?? 0) + 1}`);
    if (u.down) return bad('Knocked out');
    return undefined;
  }

  private captiveCtx() { return { det: this.detention, combat: this.combat, units: this.units }; }

  /** The radial menu on `u` with the actions from `list` that apply to them. */
  private openRadial(u: Unit, list: CaptiveAction[]) {
    const opts = actionsFor(list, this.captiveCtx(), u);
    if (!opts.length) { this.radial.close(); return; }
    const sig = opts.map(o => `${o.action.id}:${o.blocked ?? ''}`).join('|');
    this.radialFor = { id: u.id, list, sig };
    const s = this.view.toScreen(u.x, u.y);
    const title = u.captive === 'jailed' ? `Cell ${(cellOf(this.detention.prison, u.id)?.index ?? 0) + 1}` : u.role === 'traveller' ? 'Knocked out' : TYPES[u.type].name;
    this.radial.show(`unit:${u.id}`, s.x / DPR, s.y / DPR, title, opts.map(o => ({
      id: o.action.id, label: o.action.label, icon: o.action.icon, blocked: o.blocked,
      pick: () => { this.hud.toast(o.action.run(this.captiveCtx(), u)); },
    })));
    this.radialFor.sig = sig;
  }

  /** Ranger HQ: the radial menu with who can be hired (greyed out when the money is short). Tap again to close. */
  private openHq() {
    if (this.radial.key === 'hq') { this.radial.close(); return; }
    this.inspecting = null;
    const c = hqCenter(), s = this.view.toScreen(c.x, c.y);
    this.hqSig = this.hqOptionsSig();
    this.radial.show('hq', s.x / DPR, s.y / DPR, 'Ranger HQ', HIRES.map(h => ({
      id: `hire:${h.type}`, label: `${h.label} $${h.cost}`, icon: h.icon, blocked: hireBlocked(this.economy, h.cost),
      pick: () => { if (hire(this.units, this.economy, h.type)) this.hud.toast(`${h.label} hired: reporting outside HQ.`); },
    })));
  }

  private hqSig = '';
  private hqOptionsSig = () => HIRES.map(h => (hireBlocked(this.economy, h.cost) ? 0 : 1)).join('');

  /** Keep the radial on its person; refresh it when an option opens up or closes; shut it when nothing applies. */
  private updateRadial() {
    if (this.radial.key === 'hq') { // the HQ menu: follow the camera, and refresh when the money changes what you can afford
      if (this.hqOptionsSig() !== this.hqSig) { this.radial.close(); this.openHq(); return; }
      const c = hqCenter(), s = this.view.toScreen(c.x, c.y);
      this.radial.place(s.x / DPR, s.y / DPR);
      return;
    }
    const rf = this.radialFor;
    if (!rf || !this.radial.open) return;
    const u = this.units.find(x => x.id === rf.id);
    const opts = u ? actionsFor(rf.list, this.captiveCtx(), u) : [];
    const stillThere = u && (rf.list === CELL_ACTIONS ? u.captive === 'jailed' && !jobFor(this.detention, u.id) : this.onTheGround(u));
    if (!u || !stillThere || !opts.length) { this.radial.close(); return; }
    const sig = opts.map(o => `${o.action.id}:${o.blocked ?? ''}`).join('|');
    if (sig !== rf.sig) { this.openRadial(u, rf.list); return; }
    const s = this.view.toScreen(u.x, u.y);
    this.radial.place(s.x / DPR, s.y / DPR);
  }

  /** The cleanup button: start picking a spot for the crew, or cancel picking. */
  private toggleCleanupPlacing() {
    if (this.controls.placing) { this.stopCleanupPlacing('Cleanup crew not called.'); return; }
    const why = cleanupBlocked(this.cleanup, this.units);
    if (why) { this.hud.toast(why); return; }
    this.controls.placing = (x, y) => this.sendCleanup(x, y);
    this.hud.setCleanup('placing');
    this.hud.toast(this.coarse ? 'Tap the map where the cleanup crew should clear bodies and blood.'
      : 'Click where the cleanup crew should clear bodies and blood (right-click or Esc to cancel).', 4000);
  }

  private stopCleanupPlacing(msg?: string) {
    this.controls.placing = null;
    this.hud.setCleanup(this.cleanup.jobs.length >= this.cleanup.opts.maxJobs ? 'out' : 'ready');
    if (msg) this.hud.toast(msg, 1800);
  }

  /** The spot was picked: the van sets off from the west edge of town. */
  private sendCleanup(x: number, y: number) {
    const r = callCleanup(this.cleanup, this.units, { x, y });
    this.stopCleanupPlacing();
    if (!r.ok) { this.hud.toast(r.reason); return; }
    this.markers.push({ x, y, t: 0 });
    this.hud.toast('Cleanup crew on the way: their van is coming in from the west edge of town.');
  }

  /** What the crew did. The one place to react to it (later: what the service costs). */
  private onCleanupEvents(events: CleanupEvent[]) {
    for (const e of events) {
      if (e.kind !== 'done') continue;
      this.hud.toast(!e.bodies && !e.patches ? 'Cleanup crew found nothing to clean up and is heading back.'
        : `Cleanup crew done${e.bodies ? `: ${e.bodies} bod${e.bodies > 1 ? 'ies' : 'y'} taken away` : ''}${e.patches ? `${e.bodies ? ',' : ':'} blood swept up` : ''}.`);
    }
  }

  /** Slide the road's metal gate shut or open: the player's stop for new cars (the boom runs itself). */
  private toggleGate() {
    const r = toggleRoadGate(this.roadGate, this.units);
    if (r === 'blocked') { this.hud.toast('A vehicle is in the gateway. Wait until it is through before closing the gate.'); return; }
    this.hud.setGate(r === 'closing');
    this.hud.toast(r === 'closing' ? 'Gate closing: no new vehicles get through. A car already at the checkpoint is still dealt with.' : 'Gate opening: cars can drive up to the checkpoint again.');
  }

  /** Close or reopen the foot checkpoint at the booth. */
  private toggleBooth() {
    const r = toggleCheckpoint(this.checkpoint);
    this.hud.toast(!r.closed ? 'Checkpoint open: the inspector is calling people forward again.'
      : r.turnedBack !== null ? 'Checkpoint closed. The traveller being checked was sent back. The line waits.'
      : 'Checkpoint closed: the line waits until you open it.');
  }

  /**
   * A boom arm hinged at (x, y) reaching east `full` px when down. `k` is how far it is raised (0..1):
   * raised, it points up at the camera, so it looks short and its shadow stretches out instead.
   * `w` scales the thickness (the footpath gate is a smaller version of the road boom).
   */
  private drawBoom(a: Phaser.GameObjects.Graphics, x: number, y: number, full: number, k: number, closedLamp: boolean, w = 1) {
    const len = Math.max(8 * w, full * Math.cos(k * (Math.PI / 2))), ex = x + len;
    a.lineStyle(5 * w, 0x000000, 0.22).lineBetween(x + 3 * w, y + 4 * w, x + 3 * w + len + 30 * w * k, y + (4 + 3 + k * 9) * w);
    a.lineStyle((6 + k * 2) * w, 0x2a2a2a, 1).lineBetween(x, y, ex, y);
    const n = Math.max(w < 1 ? 4 : 1, Math.round(8 * len / 128)); // red and white stripes
    for (let i = 0; i < n; i++) {
      a.lineStyle((4 + k * 2) * w, i % 2 ? 0xf2f2f2 : 0xd0302a, 1).lineBetween(x + len * i / n, y, x + len * (i + 1) / n, y);
    }
    a.fillStyle(0x3a3a3a, 1).fillCircle(x - 9 * w, y, 4.5 * w);                           // counterweight
    a.fillStyle(0x222222, 1).fillRect(x - 6 * w, y - 6 * w, 12 * w, 12 * w);              // post
    a.fillStyle(closedLamp ? 0xff4a3a : 0x6aff5a, 1).fillCircle(x, y, 3 * w);             // lamp on the post
  }

  /** The road boom across the vehicle gate. */
  private drawBarrier(a: Phaser.GameObjects.Graphics) {
    this.drawBoom(a, PIVOT.x, PIVOT.y, ARM_LEN, this.barrier.k, this.barrier.blocking);
    this.drawRoadGate(a);
  }

  /**
   * The sliding metal gate: a rail across the road and on into its pocket on the east verge, and a
   * barred steel panel that runs along it (k = 0 shut across the road .. 1 slid aside).
   */
  private drawRoadGate(a: Phaser.GameObjects.Graphics) {
    const g = this.roadGate, y = RAIL.y, x0 = RAIL.x0 + PANEL_LEN * g.k, x1 = x0 + PANEL_LEN, h = 7;
    a.fillStyle(0x1c1d1e, 0.85).fillRect(RAIL.x0 - 6, y - 1, PANEL_LEN * 2 + 12, 2);            // rail
    a.fillStyle(0x000000, 0.25).fillRect(x0 + 3, y - h / 2 + 4, PANEL_LEN, h);                    // shadow
    a.fillStyle(0x5b6066, 1).fillRect(x0, y - h / 2, PANEL_LEN, h);                               // frame
    a.fillStyle(0x8d939a, 1).fillRect(x0 + 1.5, y - h / 2 + 1.5, PANEL_LEN - 3, h - 3);
    for (let x = x0 + 8; x < x1 - 4; x += 8) a.fillStyle(0x4a4e53, 1).fillRect(x, y - h / 2 + 1, 2, h - 2); // bars
    a.fillStyle(0xe0b020, 1).fillRect(x0, y - h / 2, 4, h);                                       // yellow leading edge
    for (const px of [RAIL.x0 - 6, RAIL.x1 + 2]) a.fillStyle(0x2a2a2a, 1).fillRect(px, y - 6, 6, 12); // posts
    a.fillStyle(g.blocking ? 0xff4a3a : 0x6aff5a, 1).fillCircle(RAIL.x0 - 3, y, 2.6);             // lamp on the west post
  }

  /** The staff gate: two posts and a barred metal leaf that swings open (inward, to the south) for staff. */
  private drawStaffGate(b: Phaser.GameObjects.Graphics) {
    const G = STAFF_GATE, k = this.staffGate.k;
    const px0 = G.x + 2, px1 = G.x + G.w - 2, y = G.y + TS * 0.9;
    b.fillStyle(0x2c2f31, 1).fillRect(px0 - 3, G.y - 2, 5, G.h + 4).fillRect(px1 - 2, G.y - 2, 5, G.h + 4); // posts
    const len = px1 - px0 - 2, a = k * 1.45;                    // hinged on the west post, swings south
    const ex = px0 + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    b.lineStyle(3, 0x3d4246, 1).lineBetween(px0, y, ex, ey);
    b.lineStyle(1.4, 0x9aa1a6, 1);
    for (let i = 1; i < 6; i++) { const t = i / 6, x = px0 + (ex - px0) * t, yy = y + (ey - y) * t; b.lineBetween(x, yy - 5, x, yy + 5); }
    b.fillStyle(this.staffGate.open ? 0x5aff4a : 0xffb02a, 1).fillCircle(px1 + 0.5, G.y + 4, 2); // little lamp: amber shut, green open
  }

  /**
   * Barred cell doors (slid aside while open), the slots not built yet (walled off, bare floor), cuffs
   * on anyone being led off, and a few Zs over whoever sleeps on their bunk.
   */
  private drawPrison(a: Phaser.GameObjects.Graphics) {
    const p = this.detention.prison;
    for (let i = p.cells.length; i < p.layout.maxCells; i++) {
      const r = cellRect(i), d = cellDoorLine(i);
      this.below.fillStyle(0x6f6d67, 1).fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0);
      this.below.lineStyle(1, 0x5a5853, 0.8);
      for (let k = -(r.y1 - r.y0); k < r.x1 - r.x0; k += 9) // hatched: an empty slot waiting to be built
        this.below.lineBetween(r.x0 + Math.max(0, k), r.y0 + Math.max(0, -k), r.x0 + Math.min(r.x1 - r.x0, k + r.y1 - r.y0), r.y0 + Math.min(r.y1 - r.y0, r.x1 - r.x0 - k));
      a.fillStyle(0x6c7073, 1).fillRect(d.x0 - 2, d.y - 2.5, d.x1 - d.x0 + 4, 5); // solid wall where the door will go
    }
    const now = this.time.now / 1000;
    for (const u of this.units) if (u.pose === 'lie' && onMap(u)) {
      for (let k = 0; k < 3; k++) {
        const f = (now * 0.45 + k / 3 + (u.id % 7) / 7) % 1, x = u.x + 6 + f * 8 + Math.sin(f * 6 + k) * 1.5, y = u.y - 10 - f * 16, z = 2 + f * 2.5;
        a.lineStyle(1.1, 0xffffff, 0.75 * Math.sin(f * Math.PI));
        a.lineBetween(x - z, y - z, x + z, y - z).lineBetween(x + z, y - z, x - z, y + z).lineBetween(x - z, y + z, x + z, y + z);
      }
    }
    for (const c of p.cells) {
      const d = cellDoorLine(c.index), len = d.x1 - d.x0, shift = len * 0.85 * c.door;
      a.fillStyle(0x2a2c2e, 1).fillRect(d.x0 + shift, d.y - 2, len, 4);
      for (let x = d.x0 + shift + 1.5; x < d.x0 + shift + len; x += 4) a.fillStyle(0x9aa0a4, 1).fillRect(x, d.y - 2.5, 1.6, 5);
    }
    for (const u of this.units) if (u.captive === 'cuffed' && onMap(u)) { // cuffs come off in the cell
      const c = Math.cos(u.heading), s = Math.sin(u.heading), bx = u.x - c * (u.r - 1), by = u.y - s * (u.r - 1);
      a.lineStyle(1.4, 0xc8ccd0, 1).strokeCircle(bx - s * 2.2, by + c * 2.2, 1.8).strokeCircle(bx + s * 2.2, by - c * 2.2, 1.8);
    }
  }

  /** The booth's lamp, and the footpath gate at the stop line that swings down when the booth is closed. */
  private drawBoothState(a: Phaser.GameObjects.Graphics) {
    const cp = this.checkpoint;
    const lx = BOOTH_X * TS + 7, ly = BOOTH_Y * TS + 7; // top-left corner, clear of the footpath gate post
    a.fillStyle(0x000000, 0.5).fillCircle(lx, ly, 4.5);
    a.fillStyle(cp.closed ? 0xff3a2a : 0x5aff4a, 1).fillCircle(lx, ly, 3.2);
    this.drawBoom(a, FOOT_GATE.x, FOOT_GATE.y, FOOT_GATE.len, cp.gateK, cp.closed, 0.6);
  }

  /** The painted stopping zone on the road in front of the barrier: yellow hatched box and a stop bar. */
  private drawStopZone(b: Phaser.GameObjects.Graphics) {
    const z = STOP_ZONE;
    b.lineStyle(2, 0xe8c040, 0.55).strokeRect(z.x0, z.y0, z.x1 - z.x0, z.y1 - z.y0);
    b.lineStyle(1.5, 0xe8c040, 0.22);
    for (let x = z.x0 - (z.y1 - z.y0); x < z.x1; x += 10) {
      const x0 = Math.max(z.x0, x), y0 = z.y1 - (x0 - x), x1 = Math.min(z.x1, x + (z.y1 - z.y0)), y1 = z.y1 - (x1 - x);
      b.lineBetween(x0, y0, x1, y1);
    }
    b.fillStyle(0xf2f2f2, 0.7).fillRect(z.x0, z.y1 - 3, z.x1 - z.x0, 4);
  }

  /** A small progress bar over a world point. */
  private bar(a: Phaser.GameObjects.Graphics, cx: number, y: number, k: number, css: number, color = 0xffd34d) {
    const w = 26, h = 5, x = cx - w / 2;
    a.fillStyle(0x000000, 0.65).fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
    a.fillStyle(0x3a3f33, 1).fillRect(x, y, w, h);
    a.fillStyle(color, 1).fillRect(x, y, w * k, h);
    a.lineStyle(1 * css, 0xffffff, 0.35).strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
  }

  /**
   * The road checkpoint: the officer's passport and bar at the driver's window, and the customs guard's
   * under-car mirror (he searches the spots the player taps; the bar over the car shows how far he is).
   * The mirror and its pole go on `b`, under the sprites, so the mirror slides under the car body.
   */
  private drawTraffic(a: Phaser.GameObjects.Graphics, b: Phaser.GameObjects.Graphics, css: number) {
    const t = this.traffic, by = (id: number) => this.units.find(u => u.id === id);
    for (const c of t.cars) {
      const car = by(c.id);
      if (!car) continue;
      if (c.phase === 'papers' && c.driver.checkT > 0) {
        const off = by(t.officerId);
        if (off) {
          const mx = (car.x + off.x) / 2 + 4, my = (car.y + off.y) / 2;
          a.fillStyle(0x000000, 0.3).fillRect(mx - 3, my - 3.5, 7, 9);
          a.fillStyle(0x7a2a2a, 1).fillRect(mx - 4, my - 5, 7, 9);
          a.fillStyle(0xe8d9a8, 1).fillRect(mx - 2.5, my - 3, 4, 2);
        }
        this.bar(a, car.x, car.y - 30, c.driver.seen, css);
      }
      if (c.phase === 'search') {
        const gd = by(t.guardId);
        if (gd) { // pole from the guard's hands to a round mirror pushed under the car's edge
          const dx = car.x - gd.x, dy = car.y - gd.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
          const hx = gd.x + ux * 6, hy = gd.y + uy * 6, mx = gd.x + ux * 19, my = gd.y + uy * 19;
          b.lineStyle(1.6, 0x2a2a2a, 1).lineBetween(hx, hy, mx, my);
          b.fillStyle(0x1e2226, 1).fillCircle(mx, my, 4.6);
          b.fillStyle(0xbfe0f0, 1).fillCircle(mx, my, 3.4);
          b.fillStyle(0xffffff, 0.8).fillCircle(mx - 1, my - 1, 1.1);
        }
        if (c.current) this.bar(a, car.x, car.y - 30, c.spotT / spotInfo(c.current).time, css, 0x7dff6a);
      }
    }
  }

  /** Paperwork in hand and a progress bar over the traveller being checked; a tick when they are cleared. */
  private drawCheckpoint(a: Phaser.GameObjects.Graphics, dt: number, css: number) {
    const p = checkProgress(this.checkpoint);
    if (p) {
      const u = this.units.find(x => x.id === p.id), insp = this.units.find(x => x.id === this.checkpoint.inspectorId);
      if (u) {
        if (insp) { // the passport, halfway between them
          const mx = (u.x + insp.x) / 2, my = (u.y + insp.y) / 2;
          a.fillStyle(0x000000, 0.3).fillRect(mx - 3, my - 3.5, 7, 9);
          a.fillStyle(0x7a2a2a, 1).fillRect(mx - 4, my - 5, 7, 9);
          a.fillStyle(0xe8d9a8, 1).fillRect(mx - 2.5, my - 3, 4, 2);
        }
        const w = 26, h = 5, x = u.x - w / 2, y = u.y - u.r - 13;
        a.fillStyle(0x000000, 0.65).fillRect(x - 1.5, y - 1.5, w + 3, h + 3);
        a.fillStyle(0x3a3f33, 1).fillRect(x, y, w, h);
        a.fillStyle(0xffd34d, 1).fillRect(x, y, w * p.k, h);
        a.lineStyle(1 * css, 0xffffff, 0.35).strokeRect(x - 1.5, y - 1.5, w + 3, h + 3);
      }
    }
    for (const f of this.clearedFx) f.t += dt;
    this.clearedFx = this.clearedFx.filter(f => f.t < 1.2);
    for (const f of this.clearedFx) {
      const k = f.t / 1.2, x = f.x, y = f.y - 18 - k * 10;
      if (f.ok) {
        a.lineStyle(3, 0x7dff6a, 1 - k);
        a.beginPath(); a.moveTo(x - 5, y); a.lineTo(x - 1, y + 4); a.lineTo(x + 6, y - 5); a.strokePath();
      } else {
        a.lineStyle(3, 0xff4a3a, 1 - k);
        a.lineBetween(x - 5, y - 5, x + 5, y + 5); a.lineBetween(x + 5, y - 5, x - 5, y + 5);
      }
    }
  }

  /**
   * A traveller passed inspection and is let into town: the one place that reacts to it
   * (green tick over them, entry fee paid with a "+$2" over the inspector).
   */
  /** Pop up a mission's brief or completion message and refresh the HUD objectives. */
  private announceMission(m: MissionDef | null, kind: 'brief' | 'complete') {
    this.hud.setMission(missionLines(this.missions));
    if (m) this.hud.popup.show({ id: `${m.id}:${kind}`, lines: m[kind], tone: kind === 'complete' ? 'amber' : 'green' });
  }

  /** One person or car was let through the checkpoint: count it for the mission (once, at the pay events). */
  private countAdmitted(id: number) {
    this.campaign.bus.emit('travellerAdmitted', { id });
    const done = recordMissionEvent(this.missions, 'admitted');
    this.announceMission(done, 'complete');
    if (done) this.announceMission(startNextMission(this.missions), 'brief');
  }

  /** Money for forgeries the booth caught or missed (shown over the inspector). */
  private forgery(kind: 'caught' | 'missed') {
    const insp = this.units.find(x => x.id === this.checkpoint.inspectorId);
    const at = insp ? { x: insp.x, y: insp.y - insp.r - 6 } : null;
    if (kind === 'caught') forgerCaught(this.economy, at); else forgerMissed(this.economy, at);
  }

  /** A guard took someone north of the wall: a reward if they were a forger who got through, a fine if their papers were fine. */
  private deported(id: number) {
    const tr = this.checkpoint.travellers.get(id);
    const wasAdmitted = tr?.outcome === 'admitted';
    sendHome(this.checkpoint, id);
    if (!tr || !wasAdmitted) return; // refused people were already judged at the booth
    const u = this.units.find(x => x.id === id);
    const at = u ? { x: u.x, y: u.y - u.r - 6 } : null;
    if (forgeries(tr.identity, this.checkpoint.opts.today).length || onWatchList(this.checkpoint.watchList, tr.identity.passport)) forgerCaught(this.economy, at); else wrongDeport(this.economy, at);
  }

  private travellerAdmitted(id: number) {
    this.countAdmitted(id);
    const u = this.units.find(x => x.id === id);
    if (u) { this.clearedFx.push({ x: u.x, y: u.y, t: 0, ok: true }); this.sfx.play('stamp', u); }
    const insp = this.units.find(x => x.id === this.checkpoint.inspectorId);
    travellerAdmitted(this.economy, insp ? { x: insp.x, y: insp.y - insp.r - 6 } : u ? { x: u.x, y: u.y - u.r - 6 } : null);
  }

  private commandSprint(wx: number, wy: number) {
    this.command(wx, wy);
    for (const u of this.units) if (u.selected && !isVehicle(u) && u.path.length) (u.stamina ??= newStamina()).sprint = true;
  }

  private commandFacing(wx: number, wy: number, angle: number) {
    const sel = this.units.filter(u => u.selected);
    cancelAttack(this.combat, sel);
    for (const u of sel) if (u.stamina) u.stamina.sprint = false;
    if (orderMoveFacing(sel, wx, wy, angle).length) this.markers.push({ x: wx, y: wy, t: 0 });
  }

  private command(wx: number, wy: number) {
    const sel = this.units.filter(u => u.selected);
    cancelAttack(this.combat, sel);
    for (const u of sel) if (u.stamina) u.stamina.sprint = false; // a plain move is a walk
    const moved = orderMove(sel, wx, wy);
    if (moved.length) this.markers.push({ x: wx, y: wy, t: 0 });
    const empty = sel.filter(u => isVehicle(u) && !u.crew.length);
    if (empty.length) this.hud.toast(`${TYPES[empty[0].type].name} needs a driver: select a ranger and tap the ${TYPES[empty[0].type].name.toLowerCase()} to get in.`);
  }

  /** Weapon out / put away for the selected armed units (all go up unless every one is already up). */
  private toggleReady() {
    const sel = this.units.filter(u => u.selected);
    const st = readyState(this.combat, sel);
    if (st === 'none') { this.hud.toast('Select rangers or guards on foot to draw or put away their weapons.'); return; }
    setReady(this.combat, sel, st !== 'ready');
  }

  private setStance(s: StanceId) {
    const n = setStance(this.combat, this.units.filter(u => u.selected), s);
    if (n) this.hud.toast(`${STANCES[s].label}: ${STANCES[s].hint}`, 2600);
  }

  /** Lethal / non-lethal for the selected armed units (all go non-lethal unless every one already is). */
  private toggleForce() {
    const sel = this.units.filter(u => u.selected && onMap(u));
    const cur = forceOf(this.combat, sel);
    if (cur === null) { this.hud.toast('Select rangers or guards on foot to switch weapons.'); return; }
    const next = cur === 'nonLethal' ? 'lethal' : 'nonLethal';
    setForce(this.combat, sel, next);
    this.hud.toast(next === 'nonLethal' ? 'Non-lethal: batons out. Each hit drains the blue bar; when it is empty they drop.' : 'Lethal: guns.', 2600);
  }

  /** T on desktop: step to the next stance in the list. */
  private cycleStance() {
    const cur = stanceOf(this.combat, this.units.filter(u => u.selected));
    if (cur === null) return;
    const i = cur === 'mixed' ? -1 : STANCE_IDS.indexOf(cur);
    this.setStance(STANCE_IDS[(i + 1) % STANCE_IDS.length]);
  }

  /** Weapon and stance of the selected armed units on foot, for the soldier toolbar. */
  private soldierState(): SoldierState | null {
    const sel = this.units.filter(u => u.selected && onMap(u));
    const ready = readyState(this.combat, sel), stance = stanceOf(this.combat, sel);
    const force = forceOf(this.combat, sel);
    if (ready === 'none' || stance === null || force === null) return null;
    // the button names the weapon in hand when the whole selection holds the same kind
    const names = new Set(sel.map(u => this.combat.arms.get(u.id)).filter(a => !!a).map(a => weaponDef(a!).name.split(' ').pop()!));
    return { ready: ready === 'ready', stance, force, weaponName: names.size === 1 ? [...names][0] : 'Weapon' };
  }

  private attack(target: Unit) {
    const n = orderAttack(this.combat, this.units.filter(u => u.selected), target);
    if (n) this.combatLayer.markTarget(target);
    else this.hud.toast('Only armed rangers and guards on foot can attack.');
  }

  private board(v: Unit) {
    const sel = this.units.filter(u => u.selected && !isVehicle(u) && onMap(u));
    forgetPost(this.combat, sel);
    const n = orderBoard(sel, v);
    const name = TYPES[v.type].name;
    if (!n) { this.hud.toast(`${name} is full.`); return; }
    this.markers.push({ x: v.x, y: v.y, t: 0 });
    this.sfx.play('door', v);
    if (n < sel.length) this.hud.toast(`${n} getting in. The ${name.toLowerCase()} only has ${freeSeats(v)} free seat${freeSeats(v) > 1 ? 's' : ''}.`);
  }

  private exitVehicles() {
    if (!orderUnload(this.units.filter(u => u.selected))) this.hud.toast('Select a vehicle with crew to let them out.');
    else for (const u of this.units) if (u.selected && isVehicle(u)) this.sfx.play('door', u);
  }

  /** Black smoke from the exhaust: a thick puff as the engine catches, then wisps while pulling away. */
  private spawnSmoke(dt: number) {
    for (const u of this.units) {
      if (!isVehicle(u) || !onMap(u)) continue;
      const c = Math.cos(u.heading), s = Math.sin(u.heading);
      const spr = TYPES[u.type].sprite;
      const pipe = spr.kind === 'vehicle' && spr.look === 'van' ? VAN.exhaust : EXHAUST;
      const ex = u.x + c * pipe.x - s * pipe.y, ey = u.y + s * pipe.x + c * pipe.y;
      const emit = (n: number, sp: number, r0: number, a0: number, life: number) => {
        for (let i = 0; i < n && this.smoke.length < MAX_SMOKE; i++) {
          const a = u.heading + Math.PI + (Math.random() - 0.5) * 1.3, v = sp * (0.6 + Math.random() * 0.7);
          this.smoke.push({ x: ex, y: ey, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, t: 0,
            life: life * (0.75 + Math.random() * 0.5), r0: r0 * (0.7 + Math.random() * 0.6), a0 });
        }
      };
      if (u.started) { emit(22, 42, 3.6, 0.9, 1.9); this.exhaustT.set(u.id, 0.15); continue; } // engine catches: thick black puff
      if (u.engine !== 'running') continue;
      const tl = (this.exhaustT.get(u.id) ?? 0) - dt;
      if (tl > 0) { this.exhaustT.set(u.id, tl); continue; }
      const pulling = u.path.length > 0 && u.speedNow < u.speed * 0.75;
      if (pulling) { emit(1, 18, 1.8, 0.55, 1.0); this.exhaustT.set(u.id, 0.09); }  // working hard
      else { emit(1, 8, 1.3, 0.3, 0.9); this.exhaustT.set(u.id, 0.45); }             // idling / cruising
    }
  }

  private drawSmoke(g: Phaser.GameObjects.Graphics, dt: number) {
    for (const p of this.smoke) {
      p.t += dt; const drag = Math.max(0, 1 - 1.8 * dt);
      p.vx *= drag; p.vy = p.vy * drag - 6 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.smoke = this.smoke.filter(p => p.t < p.life);
    for (const p of this.smoke) {
      const k = p.t / p.life;
      const shade = k < 0.4 ? 0x141414 : 0x2e2e2e;
      g.fillStyle(shade, p.a0 * (1 - k) * (1 - k * 0.6)).fillCircle(p.x, p.y, p.r0 * (1 + k * 3.5));
    }
  }

  /** A few tiny dust specks kicked up at the foot that just landed. */
  private spawnDust() {
    for (const u of this.units) {
      if (!u.stepped || !TYPES[u.type].dust) continue;
      const back = u.heading + Math.PI, side = u.heading + (Math.PI / 2) * u.stepSide;
      const fx = u.x + Math.cos(back) * u.r * 0.55 + Math.cos(side) * u.r * 0.4;
      const fy = u.y + Math.sin(back) * u.r * 0.55 + Math.sin(side) * u.r * 0.4;
      const n = 2 + (Math.random() < 0.5 ? 1 : 0);
      for (let i = 0; i < n && this.dust.length < MAX_DUST; i++) {
        const a = back + (Math.random() - 0.5) * 2.2, sp = 6 + Math.random() * 14;
        this.dust.push({ x: fx + (Math.random() - 0.5) * 3, y: fy + (Math.random() - 0.5) * 3,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, t: 0, life: 0.45 + Math.random() * 0.4, r0: 0.8 + Math.random() * 0.8 });
      }
    }
  }

  private drawDust(g: Phaser.GameObjects.Graphics, dt: number) {
    for (const d of this.dust) {
      d.t += dt; const drag = Math.max(0, 1 - 2.4 * dt);
      d.vx *= drag; d.vy *= drag; d.x += d.vx * dt; d.y += d.vy * dt;
    }
    this.dust = this.dust.filter(d => d.t < d.life);
    for (const d of this.dust) {
      const k = d.t / d.life;
      g.fillStyle(0xcdbb92, 0.55 * (1 - k) * (1 - k * 0.3)).fillCircle(d.x, d.y, d.r0 * (1 + k * 1.6));
    }
  }

  /**
   * Run the shift clock and keep the day / clock button in step. When it runs out the border shuts:
   * the line is turned back, and once they have walked off (or after a short wait) the day's report shows.
   */
  private tickShift(dt: number) {
    const sh = this.campaign.shift;
    if (!sh || !this.campaign.onShift) return;
    if (this.closingT === null) this.campaign.tick(dt);
    this.shiftUi.setClock(this.campaign.day, shiftRemaining(sh), shiftOvertime(sh), () => earlyCloseFine(sh));
    if (this.closingT === null && shiftRemaining(sh) <= 0) {
      this.closingT = 0;
      closeBorder(this.checkpoint, this.traffic);
      this.hud.toast('The border is closed for the night. Everyone heads home.', 4000);
    } else if (this.closingT !== null) {
      this.closingT += dt;
      if (this.closingT >= DAY_CYCLE.windDown || !visitorsAbout(this.units)) { this.closingT = null; this.shiftUi.onEnd(); }
    }
  }

  /** Morning: yesterday's people are gone, the queue and the road are empty and everyone is back at their post. */
  private startNewDay() {
    resetDay({ units: this.units, checkpoint: this.checkpoint, traffic: this.traffic, climbers: this.climbers, combat: this.combat, detention: this.detention, idle: this.idle }, this.homes);
    this.inspecting = null; this.watchFor = null; this.radial.close();
    this.searchCarId = this.lastSearchCar = this.awaitingId = null;
    this.syncSprites();
  }

  /** Show the tutorial's next step once its day has come, and plant the photo mismatch it asks for. */
  private runTutorial() {
    if (!this.campaign.onShift || this.tutorial.done) return;
    const step = this.tutorial.show(this.campaign.day);
    if (step) { this.hud.popup.show({ id: `tut:${step.id}`, lines: step.lines, tone: 'green' }); if (step.mismatch) this.tutMismatch = true; }
    if (this.inspecting !== null && this.inspecting === this.checkpoint.current) this.tutSignal('passportOpened');
    if (this.tutMismatch) {
      const next = this.checkpoint.line.map(id => this.checkpoint.travellers.get(id)).find(t => t?.stage === 'queue');
      if (next) { next.identity = { ...next.identity, passport: { ...next.identity.passport, photoMatches: false } }; this.tutMismatch = false; }
    }
  }
  private tutSignal(sig: TutorialSignal) { this.tutorial.signal(sig, this.campaign.day); }

  /** The player's Approve / Deny on the traveller at the booth: same rewards and fines as before, now earned by the player's call. */
  private judge(admit: boolean) {
    const r = decide(this.checkpoint, this.units, admit);
    if (!r) return;
    this.tutSignal('decided');
    const identity = this.checkpoint.travellers.get(r.id)?.identity;
    const ruled = !!identity && ruleRefuses(this.campaign.rule, identity); // today's card says turn them away
    if (identity) this.campaign.checkRule({ on: 'foot', identity, admitted: r.admit });
    this.inspecting = null; // decided: close the passport
    const correct = ruled ? !r.admit : r.admit === r.legit; // the card wins; otherwise in only with papers in order
    const insp = this.units.find(x => x.id === this.checkpoint.inspectorId);
    this.campaign.recordCall(correct, r.admit ? PRICES.admission : 0, insp ? { x: insp.x, y: insp.y - insp.r - 14 } : null);
    if (r.admit) { this.travellerAdmitted(r.id); if (r.forged || r.wanted) this.forgery('missed'); return; }
    this.campaign.bus.emit('travellerDenied', { id: r.id });
    if (r.forged || r.wanted) this.forgery('caught'); else if (r.legit && !ruled) this.wrongDenial(r.id); // no fine for obeying the card
    const u = this.units.find(x => x.id === r.id);
    if (u) { this.clearedFx.push({ x: u.x, y: u.y, t: 0, ok: false }); this.sfx.play('deny', u); } // denied: red cross, no announcement
  }

  /** A fine for refusing someone whose papers were fine (shown over the inspector). */
  private wrongDenial(id: number) {
    const insp = this.units.find(x => x.id === this.checkpoint.inspectorId), u = this.units.find(x => x.id === id);
    const o = insp ?? u;
    wrongDeny(this.economy, o ? { x: o.x, y: o.y - o.r - 6 } : null);
  }

  update(_t: number, delta: number) {
    if (this.pause.paused || this.hud.popup.open || this.shiftUi.open) return; // a CRT message or the shift box holds the sim
    const dt = Math.min(0.05, delta / 1000);
    this.runTutorial();
    this.controls.update(dt);
    updateBarrier(this.barrier, this.units, dt);
    updateRoadGate(this.roadGate, this.units, dt);
    tickEconomy(this.economy, dt);
    this.tickShift(dt);
    updateCheckpoint(this.checkpoint, this.units, dt);
    const waiting = awaitingDecision(this.checkpoint)?.id ?? null;
    this.awaitingId = waiting; // Approve / Deny only once the player has opened their passport (a "!" shows until then)
    this.hud.setDecision(waiting !== null && this.inspecting === waiting);
    this.searchCarId = this.traffic.cars.find(c => c.phase === 'search')?.id ?? null;
    if (this.inspecting !== null && this.inspecting === this.lastSearchCar && this.searchCarId !== this.inspecting) this.inspecting = null; // search over: close the driver's papers
    this.lastSearchCar = this.searchCarId;
    updateClimbers(this.climbers, this.checkpoint, this.units, dt);
    const shots = updateCombat(this.combat, this.units, dt);
    for (const s of shots) { if (s.downed) this.knockedOutBy.set(s.target, s.shooter); if (s.killed) this.campaign.recordKill(); }
    for (const id of updateDetention(this.detention, this.combat, this.units, dt, this.knockedOutBy)) this.deported(id);
    updateLife(this.life, this.detention, this.units, this.idle, dt);
    const gateWas = this.roadGate.open; // the cleanup van opens and shuts the gate for itself: keep the button in step
    this.onCleanupEvents(updateCleanup(this.cleanup, this.units, this.blood, dt, { idle: this.idle, barrier: this.barrier, roadGate: this.roadGate }));
    dryBlood(this.blood, dt);
    if (!this.controls.placing) this.hud.setCleanup(this.cleanup.jobs.length >= this.cleanup.opts.maxJobs ? 'out' : 'ready');
    for (const e of updateTraffic(this.traffic, this.units, this.barrier, this.roadGate, dt)) {
      const car = this.units.find(u => u.id === e.carId);
      const at = car ? { x: car.x, y: car.y - car.r - 6 } : null;
      if (e.kind === 'papersChecked') this.tutSignal('carPapers');
      if (e.kind === 'searched') this.tutSignal('carSearched');
      if (e.kind === 'seized') { contrabandSeized(this.economy, at); this.campaign.recordCall(true); continue; }   // "+$15" over the car
      if (e.kind === 'smuggled') { smugglerThrough(this.economy, at); this.campaign.recordCall(false); continue; } // "-$20" over the car
      if (e.kind !== 'passed') continue;
      const c = this.traffic.cars.find(x => x.id === e.carId);
      const rule = c ? this.campaign.checkRule({ on: 'road', vehicle: c.kind, searched: c.done.length > 0 || c.seized }) : null;
      if (rule === 'broken') this.campaign.recordCall(false);
      else if (!c?.contraband) this.campaign.recordCall(true, PRICES.carAdmission, at); // a smuggler's pass is counted by 'smuggled'
      this.countAdmitted(e.carId);                                                  // cleared: entry fee, "+$4" over the car
      carAdmitted(this.economy, at);
    }
    if (this.roadGate.open !== gateWas) this.hud.setGate(!this.roadGate.open);
    if (this.barrier.open !== this.gateSeen.barrier) this.sfx.play('gate', { x: PIVOT.x, y: PIVOT.y });
    else if (this.roadGate.open !== this.gateSeen.road) this.sfx.play('gate', { x: RAIL.x0, y: RAIL.y });
    this.gateSeen = { barrier: this.barrier.open, road: this.roadGate.open };
    const checking: number[] = []; // ids whose papers are being read right now: the foot traveller at the booth, drivers at the window
    const fp = checkProgress(this.checkpoint);
    if (fp) checking.push(fp.id);
    for (const c of this.traffic.cars) if (c.phase === 'papers' && c.driver.checkT > 0) checking.push(c.id);
    this.paper.update(checking, dt);
    for (const u of this.units) {                       // sprint stamina: only those who ever sprinted carry it
      if (!u.stamina) continue;
      const alive = onMap(u) && u.hp > 0 && !u.down;
      const was = u.stamina.active;
      u.stamina.active = stepStamina(u.stamina, alive && u.path.length > 0, dt);
      if (u.stamina.active) u.speedMul = Math.max(u.speedMul ?? 1, STAMINA.sprintMul);
      else if (was) u.speedMul = 1;
    }
    updateUnits(this.units, dt);
    for (const u of this.units) if (u.started) this.sfx.play('engine', u); // engine catches
    updateStaffGate(this.staffGate, this.units, dt);
    updateIdle(this.idle, this.units, this.combat, dt);
    this.syncSprites();
    this.climbLayer.update(this.units, dt);
    this.spawnDust();
    this.spawnSmoke(dt);
    const v = this.view, cam = this.cameras.main;
    cam.setZoom(v.zoom); cam.setScroll(v.x, v.y);
    const css = DPR / v.zoom; // world units per CSS pixel

    const b = this.below; b.clear();
    this.drawStopZone(b);
    this.drawDust(b, dt);
    for (const u of this.units) {
      const s = this.sprites.get(u.id)!;
      s.setVisible(onMap(u));
      if (!onMap(u)) continue;
      const tpl = TYPES[u.type];
      const sway = tpl.gait ? Math.sin(u.gaitPhase) * 0.1 * Math.min(1, u.speedNow / u.speed) : 0; // body rocks with each step
      s.setScale((u.pose === 'sit' ? 0.86 : u.pose === 'lie' ? 0.9 : 1) / SPRITE_SCALE); // sitting on / asleep on a bunk
      s.setPosition(u.x, u.y - (u.lift ?? 0)).setRotation(u.heading + sway + idleTurn(this.idle, u.id) + sweepSwing(this.cleanup, u.id)).setDepth(2 + u.y / 10000);
      b.fillStyle(0x000000, 0.28).fillEllipse(u.x + 2, u.y + 3, (u.r + 1) * 2, u.r * 1.7);
      // yours: a faint grey ring on the ground, always there (the green one replaces it when selected)
      if (!u.selected && tpl.controllable && u.hp > 0) b.lineStyle(1.4 * css, 0xd8d8d8, 0.22).strokeEllipse(u.x, u.y, (u.r + 5) * 2, (u.r + 5) * 1.7);
      if (u.selected) {
        b.lineStyle(2.2 * css, 0x7dff6a, 1).strokeEllipse(u.x, u.y, (u.r + 5) * 2, (u.r + 5) * 1.7);
        b.lineStyle(1.5 * css, 0x7dff6a, 0.55);
        let px = u.x, py = u.y;
        for (const p of u.path) {
          const len = Math.hypot(p.x - px, p.y - py), n = Math.max(1, Math.floor(len / (9 * css)));
          for (let i = 0; i < n; i += 2) {
            const a = i / n, c = Math.min(1, (i + 1) / n);
            b.lineBetween(px + (p.x - px) * a, py + (p.y - py) * a, px + (p.x - px) * c, py + (p.y - py) * c);
          }
          px = p.x; py = p.y;
        }
      }
    }
    for (const m of this.markers) m.t += dt;
    this.markers = this.markers.filter(m => m.t < 0.9);
    for (const m of this.markers) {
      const k = m.t / 0.9;
      b.lineStyle(2.5 * css, 0x7dff6a, 1 - k).strokeCircle(m.x, m.y, (8 + k * 20) * css);
    }

    this.combatLayer.onShots(shots, this.units);
    for (const s of shots) if (s.kind === 'ranged') this.sfx.playAt(s.from.x, s.from.y); // every firer, each burst shot
    for (const s of shots) if (s.kind === 'melee' && s.hit) this.sfx.play('baton', s.to);
    this.combatLayer.update(this.units, dt, css);
    this.moneyLayer.update(dt);
    this.idleLayer.update(this.units, dt, u => this.sprites.get(u.id)?.rotation ?? u.heading);
    this.cleanupLayer.update(this.units, dt, css, this.controls.placing && !this.coarse ? this.controls.hover : null); // touch has no pointer to follow

    const a = this.above; a.clear();
    this.drawSmoke(a, dt);
    this.drawCheckpoint(a, dt, css);
    this.drawTraffic(a, b, css);
    this.drawBarrier(a);
    this.drawBoothState(a);
    this.drawPrison(a);
    this.drawStaffGate(this.below);
    const looked = this.inspecting !== null ? this.units.find(u => u.id === this.inspecting) : undefined;
    if (looked) a.lineStyle(2 * css, 0x9fc4ff, 0.95).strokeEllipse(looked.x, looked.y, (looked.r + 6) * 2, (looked.r + 6) * 1.7);
    for (const u of this.units) if (u.selected) {
      a.fillStyle(0x000000, 0.6).fillRect(u.x - 12, u.y - u.r - 12, 24, 4);
      a.fillStyle(0x7dff6a, 1).fillRect(u.x - 12, u.y - u.r - 12, 24 * u.hp / u.maxHp, 4);
    }
    // a "!" over the traveller waiting for the player's call: tap them to open their passport
    const flagId = this.awaitingId !== null ? this.awaitingId : this.searchCarId; // a foot traveller at the booth, else a car at the search
    const wu = flagId !== null && this.inspecting !== flagId ? this.units.find(x => x.id === flagId) : undefined;
    if (wu) {
      const bob = Math.sin(this.time.now / 180) * 2, cx = wu.x, cy = wu.y - wu.r - 20 + bob;
      a.fillStyle(0x000000, 0.45).fillCircle(cx + 1, cy + 1, 9);
      a.fillStyle(0xffd23a, 1).fillCircle(cx, cy, 9).lineStyle(1.5, 0x5a3a00, 1).strokeCircle(cx, cy, 9);
      a.fillStyle(0x3a2200, 1).fillRect(cx - 1.3, cy - 5.5, 2.6, 6.5).fillRect(cx - 1.3, cy + 3, 2.6, 2.6);
    }
    // impatience of the people waiting in line: a thin bar over each head that fills (and turns red) as they wait
    for (const id of this.checkpoint.line) {
      const tr = this.checkpoint.travellers.get(id), u = this.units.find(x => x.id === id);
      if (!tr || !u || tr.impatience < 0.03) continue;
      const w = 14, x = u.x - w / 2, y = u.y - u.r - 8;
      a.fillStyle(0x000000, 0.6).fillRect(x - 1, y - 1, w + 2, 4);
      a.fillStyle(tr.impatience >= 1 ? 0xff4a3a : tr.impatience > 0.66 ? 0xff9a3a : 0xffd34d, 1).fillRect(x, y, w * tr.impatience, 2);
    }
    // seat pips under the player's own vehicles (the jeeps): filled = someone inside (first one drives).
    // The game's own vehicles (migrants' cars, the cleanup van) have none.
    for (const u of this.units) if (isVehicle(u) && onMap(u) && TYPES[u.type].controllable) {
      const n = TYPES[u.type].seats, w = 4.5, gap = 2, x0 = u.x - (n * w + (n - 1) * gap) / 2, y = u.y + u.r + 14; // clear of the vehicle's edge
      a.fillStyle(0x000000, 0.55).fillRect(x0 - 1.5, y - 1.5, n * w + (n - 1) * gap + 3, w + 3);
      for (let i = 0; i < n; i++) {
        const full = i < u.crew.length;
        a.fillStyle(full ? (i === 0 ? 0xffe27a : 0x7dff6a) : 0x55604a, full ? 1 : 0.9).fillRect(x0 + i * (w + gap), y, w, w);
      }
    }
    const box = this.controls.box;
    if (box) {
      const p0 = v.toWorld(Math.min(box.sx, box.cx), Math.min(box.sy, box.cy));
      const p1 = v.toWorld(Math.max(box.sx, box.cx), Math.max(box.sy, box.cy));
      a.fillStyle(0x7dff6a, 0.14).fillRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      a.lineStyle(1.5 * css, 0x7dff6a, 0.9).strokeRect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
    }

    const fc = this.controls.facing;
    if (fc) { // facing drag: arrow from the spot in the drag direction, dots where each one will stand
      const p0 = v.toWorld(fc.sx, fc.sy), p1 = v.toWorld(fc.cx, fc.cy);
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x), len = Math.max(Math.hypot(p1.x - p0.x, p1.y - p0.y), 24 * css);
      const tx = p0.x + Math.cos(ang) * len, ty = p0.y + Math.sin(ang) * len, h = 10 * css;
      a.lineStyle(3 * css, 0x7dff6a, 0.9).lineBetween(p0.x, p0.y, tx, ty);
      a.fillStyle(0x7dff6a, 0.95).fillTriangle(tx + Math.cos(ang) * h, ty + Math.sin(ang) * h,
        tx + Math.cos(ang + 2.4) * h, ty + Math.sin(ang + 2.4) * h, tx + Math.cos(ang - 2.4) * h, ty + Math.sin(ang - 2.4) * h);
      const n = this.units.filter(u => u.selected && !isVehicle(u)).length;
      for (const s of formationSpots(n, p0.x, p0.y, ang)) a.fillStyle(0x7dff6a, 0.55).fillCircle(s.x, s.y, 4 * css);
    }

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.08;
      this.hud.render(this.units, this.soldierState());
      const sc = this.traffic.cars.find(c => c.phase === 'search');
      this.hud.showCarSearch(sc && this.inspecting === sc.id ? { title: sc.current ? `Searching the ${spotInfo(sc.current).label.toLowerCase()}…` : 'Search the car: tap a spot (the queue waits)', anyBusy: !!sc.current,
        spots: SEARCH_SPOTS.map(sp => ({ id: sp.id, label: sp.label, done: sc.done.includes(sp.id), busy: sc.current === sp.id, k: sc.current === sp.id ? Math.round(sc.spotT / sp.time * 10) / 10 : 0 })) } : null);
      const live = this.inspecting !== null ? this.units.find(u => u.id === this.inspecting) : undefined;
      const car = this.inspecting !== null && (!live || live.role === 'motorist') ? carById(this.traffic, this.inspecting) : undefined;
      const tr = car ? car.driver : this.inspecting !== null ? travellerById(this.checkpoint, this.inspecting) : undefined;
      const answer = tr && !car && this.debugFlags.showAnswer ? rightCall(this.checkpoint, tr.identity, ruleRefuses(this.campaign.rule, tr.identity)) : undefined;
      this.hud.showPerson(tr ? personHtml(this.checkpoint, tr, car ? carStatus(car) : this.custody(tr.id), car ? 'driver' : 'traveller', this.watchFor === this.inspecting, answer) : null, tr ? itemsHtml(tr) : '', tr ? talkHtml(tr, this.checkpoint.opts.today) : '');
      this.updateRadial();
    }
  }
}
