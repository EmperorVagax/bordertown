/**
 * The guided first shift (design doc: "Start of the game"). An opening story of three still frames, then
 * short training steps that each wait for the player to do the thing they describe. Road steps wait for
 * the day the first car arrives (vehicles are not on the road on day 1). Pure logic, no Phaser or DOM.
 */

/** Things the scene reports to the tutorial as the player does them. */
export type TutorialSignal = 'passportOpened' | 'decided' | 'shiftEnded' | 'carPapers' | 'carSearched';

export interface TutorialStep {
  id: string;
  day: number;              // the step waits for this day
  lines: string[];          // header first, then the body (shown on the CRT popup)
  until: TutorialSignal[];  // any of these completes it; empty: done once shown
  mismatch?: boolean;       // the next traveller in line gets a photo that does not match
}

/** The opening cut-scene: three frames shown one after another before the first shift. */
export const OPENING_STORY: string[][] = [
  ['BORDERTOWN, 06:40', 'The old commander packs his desk. He has been reassigned to the capital, and nobody says why.'],
  ['MINISTRY OF PEACE', 'By order of the Ministry you are acting commander of Bordertown. Keep the border open. Keep it safe. Keep it funded.'],
  ['THE FOOTPATH', 'The barrier is rusting and the booth smells of old coffee. The first traveller is already walking up the path.'],
];

export const TUTORIAL_STEPS: TutorialStep[] = [
  { id: 'open-passport', day: 1, until: ['passportOpened'],
    lines: ['TRAINING 1/5', 'A traveller is at the booth. Tap them to open their passport.'] },
  { id: 'first-decision', day: 1, until: ['decided'],
    lines: ['TRAINING 2/5', 'Compare the photo with the face, read the dates against today and check the watch list. Then Approve or Deny.'] },
  { id: 'mismatch', day: 1, until: ['decided'], mismatch: true,
    lines: ['TRAINING 3/5', 'Look closely at the next one. If the photo is not the person in front of you, Deny them.'] },
  { id: 'guards', day: 1, until: [],
    lines: ['TRAINING 4/5', 'If someone runs for the line, tap your guard, then tap the runner to detain them.'] },
  { id: 'end-shift', day: 1, until: ['shiftEnded'],
    lines: ['TRAINING 5/5', 'Keep the line moving. When you are done, tap the clock at the top to end the shift and read your report. Earnings buy upgrades.'] },
  { id: 'first-car', day: 6, until: ['carPapers'],
    lines: ['THE ROAD', 'Cars now come up the road. Tap the gate button to let them in, then tap a car at the window to read the driver\'s papers.'] },
  { id: 'first-search', day: 6, until: ['carSearched'],
    lines: ['THE ROAD', 'Something feels off? Search the car: tap each zone until you find it or it is clean, then let it go.'] },
];

/** Walks through the steps in order; the scene shows `current` and reports signals. */
export class Tutorial {
  private i = 0;
  private shown = false;
  constructor(readonly steps: TutorialStep[] = TUTORIAL_STEPS) {}

  get done() { return this.i >= this.steps.length; }
  /** The step in progress, if its day has come. */
  current(day: number): TutorialStep | null {
    const s = this.steps[this.i];
    return s && s.day <= day ? s : null;
  }

  /** Call when the step's text goes up. Returns the step to show once (null if nothing new). */
  show(day: number): TutorialStep | null {
    const s = this.current(day);
    if (!s || this.shown) return null;
    this.shown = true;
    if (!s.until.length) this.next();
    return s;
  }

  /** The player did something: completes the current step if it was waiting for that. True if it moved on. */
  signal(sig: TutorialSignal, day: number): boolean {
    const s = this.current(day);
    if (!s || !this.shown || !s.until.includes(sig)) return false;
    this.next();
    return true;
  }

  /** Drop the steps of past days (a campaign that starts later, or a skip). */
  skipTo(day: number) { while (!this.done && this.steps[this.i].day < day) { this.i++; this.shown = false; } }
  skipAll() { this.i = this.steps.length; }

  private next() { this.i++; this.shown = false; }
}
