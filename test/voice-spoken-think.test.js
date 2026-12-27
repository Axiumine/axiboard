// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which sentences have a task thought through, from what was heard: a wish of
// the user's does, and what they told to someone else, or heard from them, does not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { SpokenControl } = require(srcPaths.file('src/main/voice/spoken-control'));

/** What came of each sentence, with nothing open: 'thinks', 'no-task', or null when it is for the commands and the model. */
async function heard(sentences) {
  const came = [];
  for (const said of sentences) {
    const thought = [];
    const spoken = new SpokenControl({
      confirmations: () => ({ list: () => [] }),
      plans: { current: () => null, isOpen: () => false },
      projects: () => ['Vela'],
      board: {
        view: () => null,
        think: (task) => {
          thought.push(task);
          return 'thinking';
        },
      },
    });
    const { did } = (await spoken.hear(said, Date.now(), 'hand')) ?? { did: null };
    if (did === 'thinking') assert.deepEqual(thought, [said], 'whoever thinks has the whole sentence');
    came.push([said, did === 'thinking' ? 'thinks' : did]);
  }
  return came;
}
const others = async (sentences, wanted) => (await heard(sentences)).filter(([, came]) => came !== wanted);

test('what speaks to the voice is a wish: "tell me" is for nobody else', async () => {
  assert.deepEqual(
    await others(
      [
        'Dimmi cosa faresti con la pagina di login',
        'Devo rifare la pagina di login. Dimmi cosa faresti.',
        'dimmi come faresti a dividere il parser',
        'Tell me what you would do with the login page',
        "The parser is slow: tell me what you'd do",
        'dimmi cosa ne pensi dei test, ragioniamo',
        'chiedimi quello che ti serve sui test e ragioniamo',
        "tell me what you think of the parser, let's think",
        'ask me about the tests, help me think',
      ],
      'thinks',
    ),
    [],
  );
  assert.deepEqual(await others(['Dimmi cosa faresti', 'dimmi cosa ne pensi, ragioniamo', 'chiedimi se ragioniamo', "tell me, let's think about it", 'tell me what you would do', 'ask me before acting, help me think'], 'no-task'), [], 'and without a task it is asked for');
});

test('a wish that begins a sentence of its own is one, whatever was reported before it', async () => {
  assert.deepEqual(
    await others(
      [
        'Il cliente mi ha chiesto X: aiutami a ragionare',
        'Il cliente mi ha chiesto due preventivi: aiutami a ragionare',
        'Il cliente mi ha chiesto i preventivi. Ragioniamo.',
        'Il cliente ha detto no; ragioniamo',
        'Menu mi ha detto che i test sono rossi. Aiutami a ragionare',
        'ho chiesto a Menu di fermare i test: ragioniamo',
        'Mi hanno scritto che il server è lento, siamo in ritardo: ragioniamo',
        'Hai chiesto a Menu? Ragioniamo sui test',
        'The client asked me for two prices: help me think',
        "Menu told me that the tests are red. Let's think",
        'the client told me no: help me think',
        'She said it is urgent; help me plan the tests',
      ],
      'thinks',
    ),
    [],
  );
});

test('what is still to be said or written is a task as any other', async () => {
  assert.deepEqual(
    await others(
      [
        'devo dire al cliente che siamo in ritardo: aiutami a ragionare',
        'devo rispondere al cliente: aiutami a ragionare',
        'devo rispondere al cliente, aiutami a ragionare',
        'non so cosa dirgli: aiutami a ragionare',
        'devo scrivere i test del parser: aiutami a ragionare',
        'devo scrivere i test ragioniamo',
        'scrivi un piano, aiutami a ragionare',
        'I have to tell the client that we are late: help me think',
        'I have to reply to the client, help me think',
        "I don't know what to say: help me think",
        'I have to write the tests: help me think',
        'ragiona prima di dire a Menu di fermarsi',
        'ragiona prima di dire a Menu che ragioniamo domani',
        'think first, then tell Menu to stop',
        'help me think about how to tell Menu to stop',
        "help me think about what to tell Menu: let's think",
      ],
      'thinks',
    ),
    [],
  );
});

test('a task may have words that only look like those of saying', async () => {
  assert.deepEqual(
    await others(
      [
        'message broker: aiutami a ragionare',
        'message queue: help me think about it',
        'prima di agire, aiutami a ragionare sui test',
        'il formato di dicembre va cambiato: aiutami a ragionare',
        'il venerdì di rilascio, ragioniamo',
        'il server invia al client un errore: aiutami a ragionare',
        'il server non risponde: aiutami a ragionare',
        'la risposta è lenta, ragioniamo',
        "the server does not reply, let's think",
        'come mandare i dati al servizio: aiutami a ragionare',
        'sulla scrivania ci sono due finestre, ragioniamo',
        'non so di che parametri ho bisogno: aiutami a ragionare',
        'the message that appears is wrong, help me think',
        'il messaggio che esce è sbagliato, ragioniamo',
        'domanda a cui rispondere, ragioniamoci',
        'chiedi conferma prima: aiutami a ragionare',
        'ask for the logs first: help me think',
        'alle 10:30 cade il server, ragioniamo',
      ],
      'thinks',
    ),
    [],
  );
});

test('an order for someone else holds for all that follows it, in the next sentence too', async () => {
  assert.deepEqual(
    await others(
      [
        "No, di' a Menu che ragioniamo domani",
        'e dì a Menu che ragioniamo',
        "di' anche a Menu che ragioniamo",
        'di a Menu che ragioniamo domani',
        'digli che ragioniamo domani',
        'dillo a Menu: ragioniamo domani',
        'dì: ragioniamo',
        'digli questo. Ragioniamo domani',
        'chiedi a Menu: aiutami a ragionare',
        'chiediglielo, ragioniamo domani',
        'scrivi a Menu che ragioniamo',
        'rispondigli che ragioniamo domani',
        'fai sapere a tutti che ragioniamo domani',
        'fai sapere a tutti: ragioniamo domani',
        'manda a Menu un messaggio: ragioniamo domani',
        'manda un messaggio a Menu: ragioniamo domani',
        'comunica a Menu che ragioniamo',
        'non dire a Menu che ragioniamo domani',
        'non dire a Menu: ragioniamo domani',
        'puoi dire a Menu: ragioniamo domani',
        'i test sono verdi, di a Menu: ragioniamo domani',
        "di' a Menu: dimmi cosa faresti",
        "anzi tell Menu let's think about it",
        "tell Menu: let's think",
        "Tell Menu the build is red. Let's think about it",
        'please, ask Menu: help me think',
        "don't tell Menu to make a plan, let's think",
        "write to Menu that we should think: let's think",
        "send a message to Menu: let's think",
        'reply to all reviewers, help me think',
        'write to the file, help me plan the tests',
      ],
      null,
    ),
    [],
  );
});

test('the words of someone else are no wish: those of the same sentence, and those a colon announces', async () => {
  assert.deepEqual(
    await others(
      [
        'ho già detto a Menu che ragioniamo domani',
        'gli ho detto che ragioniamo domani',
        'ho appena chiesto a Menu: aiutami a ragionare',
        'ho detto a Login page: ragioniamo domani',
        'gli ho scritto che ragioniamo',
        'scrivo che ragioniamo domani',
        'gli ho scritto: ragioniamo domani',
        'voglio dire a Menu che ragioniamo domani',
        'ho detto a Menu che è tardi, ragioniamo domani',
        "Menu told me let's think about it",
        "Menu told me: let's think about it",
        "Menu told me: ok, let's think about it",
        "I told Login page: let's think",
        "I already told Menu let's think about it",
        'she said help me think',
        'she said to me: help me think',
        'did you ask Menu to help me plan the tests',
        'I replied to Menu: help me think',
      ],
      null,
    ),
    [],
  );
});
