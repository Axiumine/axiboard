// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is said and decides something, in Italian and in English: a phrase
// counts when all of it is in the vocabulary, and in doubt it is no answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { controlIn } = require(paths.file('src/main/voice/vocabulary'));

/** What each decision is said with. */
const SAID = {
  yes: [
    'sì', 'Sì.', 'si', 'SÌ!', 'sì sì', 'Sì, sì!', 'ok, sì', 'sì, grazie', 'Sì, va bene.', 'allora sì', 'assolutamente sì', 'conferma', 'Conferma.', 'certo che sì', 'Certo che sì!', 'confermo', 'Ok, confermo.', 'sono d\'accordo', 'Sono d’accordo.',
    'procedi', 'sì, procedi pure', 'ehi Axiboard, sì', 'sì, per favore', 'Dai, sì!',
    'yes', 'Yes.', 'YES!', 'yes, yes', 'yeah', 'yes please', 'Yes, please.', 'I agree', 'ok, I agree', 'confirm', 'Confirm, please.', 'I confirm', 'proceed', 'absolutely, yes', 'approved', 'All right, yes.',
  ],
  no: [
    'no', 'No.', 'NO!', 'no no no', 'no, grazie', 'non farlo', 'No, non farlo.', 'non sono d\'accordo', 'non ora', 'assolutamente no', 'non procedere',
    'no thanks', 'No, thank you.', 'nope', 'don’t do it', 'no, don\'t do it', 'not now', 'I don\'t agree', 'absolutely no',
  ],
  'do-it': [
    'fallo tu', 'Fallo tu!', 'fallo', 'ok, sono d\'accordo, fallo tu', 'sì, fallo tu', 'va bene, fallo tu', 'fallo tu, grazie', 'dai, fallo', 'pensaci tu', 'certo, fallo pure',
    'do it', 'Ok, do it.', 'you do it', 'yes, do it for me', 'ok I agree, do it', 'please do it',
  ],
  guide: ['guidami', 'Guidami tu.', 'ok, guidami', 'sì, guidami passo passo', 'sono d\'accordo, guidami', 'guide me', 'yes, guide me', 'walk me through it please'],
  pause: ['pausa', 'Pausa!', 'metti in pausa', 'aspetta', 'Aspetta un attimo.', 'aspetta, aspetta', 'aspetta…', 'no, aspetta…', 'pause', 'wait', 'Wait, wait!', 'no, wait?', 'hold on', 'one moment please'],
  resume: ['riprendi', 'ok, riprendi', 'continua', 'sì, continua', 'vai avanti', 'riprendi pure, grazie', 'resume', 'ok, continue', 'yes, go on', 'keep going', 'Riprende.', 'reprende', 'reprendi'],
  stop: [
    'stop', 'Stop!', 'STOP STOP STOP', 'fermati', 'fermati subito!', 'no, fermati', 'no, no, stop', 'basta', 'ferma tutto', 'fermati, aspetta', 'stop, annulla', 'stop?', 'stop...',
    'stop it', 'Stop now!', 'no, stop', 'ok, stop', 'stop everything',
  ],
  cancel: ['annulla', 'Annulla.', 'no, annulla', 'annulla tutto', 'ok, annulla', 'lascia stare', 'no, lascia perdere', 'cancel', 'Cancel it.', 'no, cancel', 'never mind', 'forget it'],
  undo: ['annulla l\'ultima cosa', 'Annulla l’ultima cosa.', 'annulla l\'ultima modifica, per favore', 'undo', 'Undo that.', 'undo the last thing', 'ok, undo the last change', 'Undo that last change.', 'take it back', 'ok, take that back', 'Rimetti com’era.', 'torna indietro sull\'ultima modifica'],
  explain: ['spiega meglio', 'Spiega meglio.', 'spiegami meglio, per favore', 'puoi spiegare meglio?', 'non ho capito', 'ok, spiega meglio', 'explain better', 'Can you explain it better?', 'I don\'t understand', 'explain again please'],
  'step-done': ['fatto', 'Fatto!', 'l\'ho fatto', 'ok, fatto', 'ho finito', 'prossimo passo', 'done', 'I\'m done', 'next step please'],
  'show-where': ['fammi vedere dove', 'Fammi vedere dov’è.', 'mostrami dove, per favore', 'ok, mostrami dov\'è', 'show me where', 'Show me where it is.', 'ok, show me where please'],
  again: ['riprova', 'Riprova, per favore.', 'prova di nuovo', 'try again', 'ok, retry'],
};

/** Said near an answer, and none. */
const NO_ANSWER = [
  // The word is in the phrase, and the phrase is about something else.
  'non so se dire sì', 'stop al test di ieri', 'no, aspetta, sì ma…', 'sì ma prima guarda il log', 'sì, però cambia il modello', 'sì e no', 'forse sì', 'penso di sì', 'credo di no', 'direi di sì',
  'mi ha detto di sì', 'se dico sì che succede', 'non dire sì', 'sì, quello di ieri', 'il pulsante sì non funziona', 'ho detto fallo tu a Marco', 'fallo tu il caffè', 'non fallo', 'non guidami', 'conferma la prenotazione', 'mi conferma', 'certo che no', 'certo che', 'confirm the order',
  'fermati al passo 3', 'non fermarti', 'metti stop nel testo', 'annulla la riunione di domani', 'annulla l\'ordine', 'riprendi il discorso di prima', 'continua a leggere il file', 'pausa pranzo', 'aspetta che finisca il test',
  'fammi vedere dove hai scritto il test', 'fammi vedere', 'mostrami dove si trova la sessione di ieri', 'dove', 'show me where the log is', 'show me', 'show me where?', 'sì, fammi vedere dove', 'don\'t show me where',
  'spiega meglio il secondo errore', 'spiegami il piano', 'la pausa è finita', 'chiudi la sessione', 'apri le impostazioni', 'approvo solo la prima parte', 'sono d\'accordo con Marco', 'sono d\'accordo a metà',
  'I would say yes', 'yes but not now', 'yes and no', 'maybe yes', 'say yes', 'don\'t say yes', 'yes to the first one', 'yesterday', 'no idea', 'no problem', 'no wait yes', 'yes no', 'no yes', 'stop the server', 'stop yesterday\'s test',
  'do it later', 'do it again', 'don\'t', 'don\'t stop', 'don\'t cancel', 'don\'t wait', 'non stop', 'non annulla', 'do not wait', 'never do it', 'can you do it', 'cancel my subscription', 'pause the video', 'wait for the tests', 'go on about the plan', 'guide me to the station',
  'undo the commit', 'take it back to the shop', 'rimetti com\'era il file di ieri', 'torna indietro', 'explain the plan', 'I agree with him', 'I agree but change the model',
  // Two decisions that do not go together.
  'sì no', 'no sì', 'no, fallo tu', 'fallo tu, no', 'sì, annulla', 'annulla, sì', 'sì, aspetta', 'aspetta, sì', 'sì, stop', 'no, guidami', 'fallo tu, guidami', 'guidami, anzi fallo tu', 'pausa, riprendi', 'yes, stop', 'no, do it', 'do it, wait',
  'sì, spiega meglio', 'annulla l\'ultima cosa, sì', 'no, riprendi', 'stop, riprendi',
  // Whoever said it had not decided, or was cut.
  'sì?', 'fallo tu?', 'no?', 'yes?', 'do it?', 'annulla?', 'riprendi?', 'togli il passo 3?', 'sì…', 'sì...', 'yes..', 'sì？', 'sì⁇', 'sì؟', 'sì‽', 'yes ⁈', 'sì ․․', 'sì 🤔', 'yes 👎', 'yes (no)', 'sì/no', 'sì*', 'sì，', 'sì,', 'sì -', 'Yes—', 'fallo tu,',
  // What shows that one listens, or is there around an answer, is none.
  'ok', 'Ok.', 'okay', 'ok ok', 'va bene', 'Va bene, grazie.', 'd\'accordo', 'certo', 'bene', 'perfetto', 'grazie', 'per favore', 'mm', 'mhm', 'ehm', 'ah', 'eh sì', 'ehm sì', 'uh, yes', 'sure', 'of course', 'thank you', 'thanks', 'please',
  'vai', 'fai tu', 'go ahead', 'allora', 'sì, allora', 'yes, well', 'ok, bene', 'ehi Axiboard', 'Axiboard',
  // Nothing, and what no one here reads.
  '', '   ', '.', '?', '…', '!!!', 'はい', 'sì はい', 'да', 'yes да', '✅', 'oui', 'ja', '3', 'passo 3', 'tre',
  // A long one is a speech, also when it repeats one word.
  Array.from({ length: 60 }, () => 'sì').join(' '), `sì${' '.repeat(200)}`,
];

test('each decision, in the two languages, alone and with what is said around it', () => {
  for (const [kind, phrases] of Object.entries(SAID)) for (const phrase of phrases) assert.deepEqual(controlIn(phrase), { kind }, phrase);
});

test('"no, wait" is a pause and a no: which of the two depends on what is open', () => {
  for (const phrase of ['no, aspetta', 'No, aspetta un attimo.', 'aspetta, no', 'no, wait', 'No, hold on!']) assert.deepEqual(controlIn(phrase), { kind: 'pause', orNo: true }, phrase);
});

test('what only holds the word, says two things, or was not surely said is no answer', () => {
  for (const phrase of NO_ANSWER) assert.equal(controlIn(phrase), null, JSON.stringify(phrase));
});

test('no phrase of one decision, in front of a word that is not known or after it, is still one', () => {
  for (const phrases of Object.values(SAID)) {
    for (const phrase of phrases) for (const around of [`${phrase} domani`, `lunedì ${phrase}`, `se ${phrase}`, `${phrase} ma`, `not ${phrase}`, `${phrase} tomorrow`]) assert.equal(controlIn(around), null, around);
  }
});

test('a step taken out of the plan, by its number', () => {
  for (const [phrase, step] of [
    ['togli il passo 3', 3], ['Togli il passo tre.', 3], ['ok, togli il passo 3', 3], ['togli il passo numero 2, grazie', 2], ['togli il passo n. 2', 2], ['rimuovi il terzo passo', 3], ['elimina il punto 10', 10],
    ['togli passo uno', 1], ['cancella il passaggio dodici', 12], ['togli il 3° passo', 3], ['togli il 3º passo', 3], ['leva il primo passo per favore', 1],
    ['remove step 3', 3], ['Remove step three.', 3], ['remove the third step', 3], ['please remove step number 4', 4], ['delete the 2nd step', 2], ['take out step 12', 12], ['drop step 1', 1],
  ]) assert.deepEqual(controlIn(phrase), { kind: 'remove-step', step }, phrase);
  for (const phrase of [
    'togli il passo', 'togli il passo zero', 'togli il passo 0', 'togli il passo 300', 'togli i passi 2 e 3', 'togli il passo 3 e fallo tu', 'togli il passo 3, fallo tu', 'togli il passo 3, sì', 'sì, togli il passo 3',
    'togli il passo 2, togli il passo 3', 'non togliere il passo 3', 'togli il passo giusto', 'togli il passo dopo', 'non togli il passo 3', 'togli il passo 3 ma', 'remove the step', 'remove the last step', 'remove step 3 from the list', 'don\'t remove step 3', 'remove 3',
  ]) assert.equal(controlIn(phrase), null, phrase);
});

test('a step explained, by its number', () => {
  for (const [phrase, step] of [['spiega meglio il passo 2', 2], ['spiegami il passo due', 2], ['Explain step 3.', 3], ['explain step 3 better', 3], ['ok, spiega il passo 2 per favore', 2]]) assert.deepEqual(controlIn(phrase), { kind: 'explain-step', step }, phrase);
  for (const phrase of ['spiega il passo', 'spiega il passo 2 e fallo', 'non spiegare il passo 2', 'explain the steps']) assert.equal(controlIn(phrase), null, phrase);
});

test('one of a list, by its place or its number', () => {
  for (const [phrase, place] of [
    ['la prima', 1], ['La seconda.', 2], ['il terzo', 3], ['ok, la seconda', 2], ['la seconda, grazie', 2], ['la numero tre', 3], ['quella numero 2', 2], ['numero due', 2], ['la 2', 2],
    ['the first one', 1], ['The second.', 2], ['third one please', 3], ['number two', 2], ['the 2nd one', 2], ['number 12', 12],
  ]) assert.deepEqual(controlIn(phrase), { kind: 'pick', place }, phrase);
  for (const phrase of [
    'prima', 'prima di tutto', 'la prima volta', 'la prima o la seconda', 'la prima, la seconda', 'sì, la prima', 'non la prima', 'la prima?', 'il due', 'the one', 'one', 'second', 'number', 'numero zero', 'the last one', 'the next one', 'quella rossa',
    'the first one is wrong', 'il secondo tempo',
  ]) assert.equal(controlIn(phrase), null, phrase);
});
