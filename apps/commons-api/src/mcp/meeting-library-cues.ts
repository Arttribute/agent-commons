import { addressedCue, normalize } from './meeting-cues';
import type { MeetingAsset } from './meeting-library';

const ordinals = ['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
const kinds: Record<string, string> = {
  deck: 'presentation', slides: 'presentation', powerpoint: 'presentation', presentation: 'presentation',
  workbook: 'spreadsheet', spreadsheet: 'spreadsheet', excel: 'spreadsheet', sheet: 'spreadsheet',
  image: 'image', photo: 'image', picture: 'image', pdf: 'pdf',
};
function terms(text: string) {
  return normalize(text).replace(/\bq (one|two|three|four|[1-4])\b/g, (_, n) => 'q' + (Number(n) || ordinals.indexOf(n) + 1))
    .split(' ').filter(t => t && !['our','us','my','me','for','the','a','an','to','everyone','please','team','about','of','your','on','in','from','library'].includes(t));
}

// The host must explicitly ask the named agent to present. Match against
// approved aliases only, never raw private document text or another agent's
// index. An ambiguous instruction cannot select a file by recency.
export function libraryCue(name: string, utterance: unknown, grants: MeetingAsset[], current: string | null, shown: number) {
  const addressed = addressedCue(name, 'host', utterance);
  if (!addressed) return;
  const { time } = addressed;
  const cue = addressed.cue
    .replace(/^(?:can we see|could we see|let s see|lets see|let me see|let us see|would you mind showing) /, 'show ')
    .replace(/^(?:(?:could|can|would|will) you |please )+/,'').replace(/ (?:please|for us|for me|now)$/,'');
  const active = grants.find(g => g.grantId === current);
  const result = (asset: MeetingAsset, page: number, walk = false) =>
    page >= asset.firstPage && page <= asset.lastPage ? { assetId: asset.grantId, target: page - 1, time, walk } : undefined;
  if (/^(?:stop|end)(?: the)?(?: sharing| presenting| presentation| screenshare)?$/.test(cue)) {
    return { assetId: null, target: -1, time, walk: false };
  }
  if (active && shown >= 0) {
    if (/^(?:next|advance)(?: slide| page)?$/.test(cue)) return result(active, shown + 2);
    if (/^(?:previous|go back|back)(?: slide| page)?$/.test(cue)) return result(active, shown);
    if (/^(?:pause|hold|pause here|hold here)$/.test(cue)) return result(active, shown + 1);
    if (/^(?:continue|keep going|resume)$/.test(cue)) return result(active, shown + 2, true);
  }
  const request = /^(show|present|share|display|bring up|pull up|open|put up|put on screen|go to|switch to|put on|walk (?:us|me) through|take (?:us|me) through|go through|run through|give (?:us|me) a tour of) (.+)$/.exec(cue);
  if (!request) return;
  const walk = /through|tour/.test(request[1]) || / and (?:walk|take|talk) us through (?:it|them)$/.test(request[2]);
  let subject = request[2].replace(/ and (?:walk|take|talk) us through (?:it|them)$/,'');
  if (/\b(?:not|don|dont|never|without|except|instead|unless|if|or|and|then|delete|send|secret|private|hidden)\b/.test(subject)) return;
  const index = /(?:^| )(?:slide|page)(?: number)? (\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/.exec(subject);
  const page = index ? Number(index[1]) || ordinals.indexOf(index[1]) + 1 : undefined;
  if (index) subject = subject.replace(index[0], ' ');
  const words = terms(subject);
  if (!words.length) return active && page ? result(active, page, walk) : undefined;
  const type = words.map(w => Object.hasOwn(kinds, w) ? kinds[w] : '').filter(Boolean);
  const wanted = words.filter(w => !Object.hasOwn(kinds, w));
  if (type.length > 1 || (!wanted.length && !type.length)) return;
  const matches = grants.filter(asset => {
    if (type[0] && type[0] !== asset.kind) return false;
    const label = terms(asset.label);
    return wanted.every(t => label.includes(t));
  });
  if (matches.length !== 1) return;
  return result(matches[0], page ?? matches[0].firstPage, walk);
}
