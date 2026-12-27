// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words, in Italian and in English, for what does not simply come back.
// They are read in a plain text (plain, voice/words.ts): small letters without
// accents, one space apart. A word too many only asks for a click, and one that
// is missing lets a yes be spoken: in doubt a word is here.

export type Lasting = 'deletes' | 'moves' | 'overwrites' | 'publishes';

/** The pronouns an Italian verb takes at its end: mandaLO, inviaGLIELO, comprateNE. */
const PRONOUNS = '(?:(?:gli|me|te|ce|ve|se)e?(?:l[oaie]|ne)|[mtcv]i|si|l[oaie]|ne|gli)?';
/** Italian verbs in -are by their roots, in every form they are asked for in. "Pagine" and "page" are none of "pagare". */
const are = (roots: string): string => `(?:${roots})(?:(?:are|ar|a|ate|i?amo|ando|at[oaie])${PRONOUNS}|i|o|ano|ino|er(?:o|a|ai|emo|ete|anno|ei|ebbe|ebbero)|av(?:a|o|i|ano|amo|ate))`;
/** Any word that begins so. */
const begins = (roots: string): string => `(?:${roots})[a-z]*`;
/** These words between two others. */
const upTo = (words: number): string => `(?: [a-z0-9]+){0,${words}}`;

const PUBLIC_THING = '(?:issue|issues|ticket|tickets|pull request|pull requests|merge request|pr|prs)';
const ACCOUNT = '(?:account|accounts|utent[ei]|users?|abbonament[oi]|subscriptions?|serviz(?:io|i)|services?|licenz[ae]|licen[cs]es?)';
const ORDERED = '(?:ordin[ei]|orders?|prenotazion[ei]|bookings?|reservations?|modific(?:a|he)|changes|commits?)';
/** Somebody a word may go to. Not "user", nor "utente": they are in half of what is asked of a program. */
const SOMEBODY = '(?:client[ei]|colleg(?:a|hi|he)|fornitor[ei]|capo|team|squadra|gruppo|tutti|customers?|clients?|suppliers?|boss|colleagues?|everyone|everybody)';
const THE = '(?:(?:il|lo|la|i|gli|le|the|our|my|your|all) )?';
/** What "write to" is followed by when nobody reads it. */
const NOBODY = '(?:mano|capo|destra|sinistra|parole|voce|terminale|schermo|fianco|lato|matita|macchina|pagina|video|console|file|disco|log)';
/** Where something is for others to see. "Online" alone is also what a help is. */
const LIVE = '(?:online|on line|in linea|in rete|live)';

// eslint-disable-next-line security/detect-non-literal-regexp -- made of the words of this file alone, never of what is read
const anyOf = (...phrases: readonly string[]): RegExp => new RegExp(String.raw`\b(?:${phrases.join('|')})\b`);

const SAID: Readonly<Record<Lasting, RegExp>> = {
  deletes: anyOf(
    begins('disd|spegn|spubblic|unpublish|unsubscrib|shutdown|cancell|elimin|rimuov|rimoz|svuot|togli|puli|ripuli|disinstall|distrugg|distrutt|demol|sbarazz|revoc'),
    are('butt|scart|cestin|lev'),
    'rm|rmdir',
    begins('delet|remov|eras|purg|trash|discard|clean|truncat|uninstall|prun|destroy|unlink|revok|obliterat|terminat'),
    '(?:shut|shuts|shutting)(?: it| them| the [a-z]+)? down|power(?:s|ed|ing)?(?: it| them| the [a-z]+)? off',
    'wip(?:e|es|ed|ing)|drop(?:s|ped|ping)?|shred(?:s|ded|ding)?|nuk(?:e|es|ed|ing)|kill(?:s|ed|ing)?',
    '(?:fai|far|fate|fare|fall[oaie]|farl[oaie]|fatel[oaie]) (?:sparire|fuori)',
    `(?:throw|throws|threw|thrown|throwing|give|gives|giving|gave)${upTo(4)} away`,
    `(?:throw|throws|threw|thrown|throwing)${upTo(4)} out`,
    '(?:get|gets|getting|got) rid of',
    `(?:tear|tears|tearing|tore|take|takes|taking|took|bring|bringing)${upTo(4)} down`,
    `${begins('chiud|disattiv|disabilit|annull|clos|deactivat|disabl|cancel')}${upTo(3)} ${ACCOUNT}`,
    `${begins('annull|cancel|undo')}${upTo(3)} ${ORDERED}`,
  ),
  moves: anyOf(begins('spost|rinomin|trasfer|archiv|migra|renam|transfer'), 'move|moves|moved|moving|mv'),
  overwrites: anyOf(
    begins('sovrascriv|sostitu|rimpiazz|ripristin|azzer|riscriv|formatt|overwrit|replac|restor|revert|reset|rebas|rewrit|rollback'),
    'forc(?:e|es|ed|ing)|formats?|mkfs|amend(?:s|ed|ing)?|squash(?:es|ed|ing)?|alter table',
    `${begins('scriv|salv|write|writing|wrote|sav')}${upTo(1)} (?:sopra|over)`,
    `roll(?:s|ed|ing)?${upTo(2)} back`,
    `${begins('aggiorn|cambi|modific|punt|updat|chang|edit|set|point')}${upTo(5)} (?:dns|domini[oi]?|domains?)`,
  ),
  publishes: anyOf(
    begins('pubblica|pubblich|sped|rilasci|distribu|condivid|annunci|acquist|inoltr|prenot|bonific'),
    are('invi|mand|pag|pagh|compr|don|twitt'),
    'pagament[oi]|caricare|mail',
    'posta|postare|postando|postiamo|postat[oaie]|posta(?:r)?l[oa]|invita|invitate|invitiamo|invitar(?:e|l[oaie])|invital[oaie]',
    `caric[a-z]+${upTo(6)} (?:su|sul|sullo|sulla|sui|sugli|sulle|online|on line|in rete|server|cloud)`,
    'caric(?:a|ar|ate)l[oaie]',
    `(?:${begins('mett')}|${are('port|pass')})${upTo(6)} (?:${LIVE}|in vendita)`,
    `rend(?:i|ere|iamo|ete|il[oaie]|erl[oaie])${upTo(6)} pubblic(?:o|a|i|he)`,
    `(?:vai|vado|va|andare|andiamo|andate|andando) ${LIVE}`,
    'al pubblico|to the public|in produzione|in production|in prod|to production|to prod',
    `(?:fai|fare|fate|effettua|completa|conferma)${upTo(1)} (?:ordine|ordini)`,
    `${begins('rispond')}${upTo(1)} (?:mail|email|client[ei]|comment[oi]|messagg(?:io|i)|recension[ei]|${PUBLIC_THING})`,
    `${begins('firm|sign')}${upTo(1)} ${begins('contratt|accord|contract|agreement')}`,
    begins('push|deploy|publish|releas|send|upload|merg|submit|email|purchas|donat|retweet'),
    'pay|pays|paid|paying|buy|buys|buying|bought|sent|posts?|posted|posting|shar(?:e|es|ing)|tweet(?:s|ed|ing)?|announc(?:e|es|ed|ing)|ship(?:s|ped)?|shipping (?:it|the|this|that|to)',
    `(?:go|goes|going|went) ${LIVE}`,
    `(?:put|puts|putting|bring|brings|bringing|take|takes|taking)${upTo(4)} (?:online|offline|live)`,
    `(?:make|makes|making|made) (?:it|them|this|the)${upTo(3)} public`,
    '(?:reply|replies|replied|replying) to',
    'forward(?:s|ed|ing)? (?:it|them|this|the|that)',
    'book(?:s|ed|ing)? (?:a|me|us)',
    'order(?:s|ed|ing)? (?:it|them|a|an|some|more|one|two|three|[0-9]+)',
    '(?:place|places|placing|placed) (?:an|the|my|our) orders?',
    'invite (?:the|him|her|them|everyone|all|people)',
    'subscrib(?:e|es|ed|ing)',
    begins('iscriv'),
    // "Tell me" is what the user is told here.
    'notif(?:y|ies|ied|ying)(?! me| us)',
    'notifica(?:re|te|ndo|l[oaie]|gliel[oaie])',
    'notifica (?:il|lo|la|i|gli|le|tutti)',
    'avvis(?:a|er)(?!(?:r|te)?[mc]i)[a-z]*',
    `${begins('chiam|contatt|telefon|inform|avvert|call|contact|text|messag|tell|warn')} ${THE}${SOMEBODY}`,
    `(?:${begins('scriv')} (?:al|allo|alla|ai|agli|alle|a)|(?:write|writes|writing|wrote) to) ${THE}${SOMEBODY}`,
    `${begins('scriv')} a (?!${NOBODY})[a-z]+`,
    'scriv(?:i|er|ete)(?:gli|gliel[oaie])',
    `${begins('apr|crea|fai|fare|chiud|comment|open|make|making|rais|clos')}${upTo(3)} ${PUBLIC_THING}`,
  ),
};

/** What is not done to anyone: the name of a field, a key. */
const HARMLESS = /\b(?:(?:campo|campi|indirizzo|indirizzi|colonna) e ?mail|e ?mail (?:field|fields|address|addresses|input|column)|(?:premi|tasto|premere) invio)\b/g;

/** Whether a plain text speaks of something of this kind. */
export const saysThat = (kind: Lasting, text: string): boolean => SAID[kind].test(text.replace(HARMLESS, ' '));
