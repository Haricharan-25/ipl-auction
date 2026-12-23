const STORAGE_KEY = 'ipl_announcer_voice';

class AnnouncerVoice {
  constructor() {
    this.supported =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';
    try {
      this.enabled = this.supported && localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      this.enabled = false;
    }
    this.lastKey = '';
  }

  isSupported() {
    return this.supported;
  }

  isEnabled() {
    return this.supported && this.enabled;
  }

  setEnabled(val) {
    this.enabled = this.supported && Boolean(val);
    try {
      localStorage.setItem(STORAGE_KEY, String(this.enabled));
    } catch {
      // ignore storage errors
    }
    if (!this.enabled) this.stop();
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  stop() {
    if (!this.supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  speak(text, { dedupeKey = '', rate = 1.08, pitch = 1.02 } = {}) {
    if (!this.isEnabled() || !text) return;
    if (dedupeKey && this.lastKey === dedupeKey) return;
    if (dedupeKey) this.lastKey = dedupeKey;

    try {
      // Always cancel queued utterances so speech never backs up
      window.speechSynthesis.cancel();
      const utter = new window.SpeechSynthesisUtterance(String(text));
      utter.rate = rate;
      utter.pitch = pitch;
      utter.lang = 'en-IN';
      const voices = window.speechSynthesis.getVoices?.() || [];
      const pick =
        voices.find((v) => /en[-_]IN/i.test(v.lang)) ||
        voices.find((v) => /en[-_]GB/i.test(v.lang)) ||
        voices.find((v) => /^en/i.test(v.lang));
      if (pick) utter.voice = pick;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore speech errors
    }
  }

  formatSpokenPrice(lakhs = 0) {
    const n = Number(lakhs) || 0;
    if (n >= 100) {
      const cr = n / 100;
      return `${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/\.?0+$/, '')} crore`;
    }
    return `${n} lakh`;
  }

  playerIntro(name, basePrice) {
    this.speak(`Next up, ${name}, base price ${this.formatSpokenPrice(basePrice)}`, {
      dedupeKey: `intro:${name}`
    });
  }

  goingOnce(playerId) {
    this.speak('Going once', { dedupeKey: `once:${playerId}`, rate: 1.02 });
  }

  goingTwice(playerId) {
    this.speak('Going twice', { dedupeKey: `twice:${playerId}`, rate: 1.05 });
  }

  sold(name, teamName, amount) {
    this.speak(`Sold to ${teamName} for ${this.formatSpokenPrice(amount)}!`, {
      dedupeKey: `sold:${name}:${amount}`,
      rate: 1.12,
      pitch: 1.08
    });
  }

  unsold(name) {
    this.speak('Unsold', { dedupeKey: `unsold:${name}`, rate: 1.0 });
  }

  hugeSix(overBall = '') {
    this.speak('Huge six!', { dedupeKey: `six:${overBall}`, rate: 1.16, pitch: 1.1 });
  }

  bigWicket(overBall = '') {
    this.speak('Out! Big wicket!', { dedupeKey: `w:${overBall}`, rate: 1.14, pitch: 1.06 });
  }

  drsTaken(id = '') {
    this.speak('Review taken! Going upstairs to the third umpire', {
      dedupeKey: `drs-take:${id}`,
      rate: 1.08
    });
  }

  drsVerdict(verdict, id = '') {
    const line =
      verdict === 'NOT_OUT'
        ? 'Decision overturned! Not out!'
        : verdict === 'UMPIRES_CALL'
        ? "Umpire's call!"
        : 'Out!';
    this.speak(line, { dedupeKey: `drs-verdict:${id}`, rate: 1.1 });
  }
}

export const announcerVoice = new AnnouncerVoice();
