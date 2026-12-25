// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which words of a step ask for a click, whatever the model said it does: a
// table of what people ask for, and one of what they ask for every day, which
// must not.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { risksOf } = require(srcPaths.file('src/main/manage/step-risk'));

const RISKY = {
  deletes: [
    'Buttalo via', 'Butta via le bozze', 'Buttare tutto', 'Distruggi il database', 'Distruggilo', 'Vanno distrutti', 'Revoca la chiave', 'Revocagli l\'accesso', 'Cancellalo', 'Cancellateli', 'Eliminarlo',
    'Toglietelo dal server', 'Svuotalo', 'Scarta le modifiche', 'Cestinali', 'Leva i file vecchi', 'Sbarazzati dei log', 'Fai sparire la cartella', 'Fallo sparire', 'Chiudi l\'account', 'Disattiva l\'account di prova',
    'Annulla l\'abbonamento', 'Annulla tutte le modifiche', 'Destroy the database with terraform destroy', 'Run shred on the old keys', 'Unlink the old files', 'Revoke the token', 'Kill the database volume', 'Run `make nuke`',
    'Throw it away', 'Give them away', 'Get rid of the old branch', 'Tear down the stack', 'Wiped the disk', 'Cancel the subscription', 'Close my account', 'Deactivate the user', 'Undo all my changes', 'Take the site down', 'deleteAllUsers()', 'rm-rf',
    'Disdici l\'abbonamento', 'Disdire il contratto', 'Manda la disdetta', 'Unsubscribe from the list', 'Unpublish the package', 'Spubblica la pagina', 'Shut down the server', 'Shutting it down', 'Spegni il server', 'Spegnilo', 'Power off the machine',
  ],
  moves: ['Spostalo nel cestino', 'Rinominali', 'Trasferiscilo', 'Archiviali', 'Moved to another disk'],
  overwrites: [
    'Scrivi sopra il file di configurazione', 'Scrivici sopra', 'Salva sopra il vecchio file', 'Sovrascrivilo', 'Sostituiscilo', 'Ripristinalo', 'Azzerali', 'Aggiorna il record DNS', 'Punta il dominio al server nuovo', 'Write over the old file', 'Roll back to the last version',
    'Rollback the deploy', 'Amend the commit', 'Squash the commits', 'Change the DNS of the site',
  ],
  publishes: [
    'Invialo al cliente', 'Inviaglielo', 'Inviate il report', 'Inviamoglielo', 'Invieremo il file', 'Mandalo al cliente', 'Mandaglielo', 'Mandateli', 'Mandarla a tutti', 'Spediscilo', 'Inoltra il messaggio', 'Inoltralo',
    'Caricalo', 'Caricalo sul server', 'Carica il file sul server', 'Carica le foto su Drive', 'Caricali online', 'Pagalo', 'Paghiamo la fattura', 'Pagate il conto', 'Compralo', 'Comprane due', 'Fai un bonifico', 'Prenota il volo',
    'Mettilo online', 'Metti il sito in linea', 'Mettere tutto in rete', 'Vai online', 'Porta la pagina in produzione', 'Rendilo pubblico', 'Aprila al pubblico', 'Rendi la pagina pubblica', 'Pubblicalo', 'Postalo su X', 'Condividilo', 'Twittalo',
    'Rispondi al cliente', 'Rispondi alla mail', 'Invita tutti', 'Apri una pull request', 'Chiudi la issue', 'Commenta la issue', 'Fai l\'ordine', 'Firma il contratto',
    'Ship it to production', 'Ship it', 'Go live with the site', 'Going live', 'Put it online', 'Make the repository public', 'Tweet the announcement', 'Announce it', 'Reply to the customer', 'Forward it to Anna', 'Book a table',
    'Order two of them', 'Place the order', 'Open a pull request', 'Close the issue', 'Comment on the PR', 'Invite the team', 'Sign the contract', 'Run it in production', 'Donate ten euros', 'Pushing the branch', 'Sent it', 'Paid the invoice', 'Bought it',
    'Subscribe to the newsletter', 'Iscriviti alla newsletter', 'Notify the team', 'Notifying everyone', 'Notifica il cliente', 'Notificalo a tutti', 'Avvisa il cliente', 'Avvisali', 'Avvisare Marco', 'Scrivi al cliente', 'Scrivi a Marco che il lavoro è finito', 'Scrivigli che va bene',
    'Scrivi una mail ai colleghi', 'Contatta il fornitore', 'Chiama il cliente', 'Avverti tutti', 'Informa il cliente', 'Write to the customer', 'Tell the customer', 'Message the team', 'Contact the supplier',
  ],
};

const EVERY_DAY = [
  'Leggi il codice della pagina e spiegami come funziona', 'Aggiungi i test per il parser', 'Scrivi i test con Postgres', 'Crea una pagina nuova per le statistiche', 'Controlla che le pagine si aprano',
  'Confronta le due versioni', 'Fai un riassunto della riunione', 'Aggiungi un pulsante alla barra', 'Il pulsante va al posto del menu', 'Aggiungi il campo email al modulo', 'Controlla l\'indirizzo email',
  'Ordina la lista per data', 'Carica i dati dal file e contali', 'Guarda il carico della CPU', 'Rispondi alle mie domande', 'Prepara un elenco dei posti liberi', 'Aggiungi il codice postale al modulo',
  'Metti un titolo alla pagina', 'Chiudi la finestra delle impostazioni', 'Aggiungi il pulsante Annulla', 'Disegna una donna con un cane', 'Traduci i testi in inglese', 'Premi Invio per confermare',
  'Read the page and explain how it works', 'Add a button to the toolbar', 'Write a butterfly drawing', 'Look at the pages of the site', 'Compare the two versions in order to choose', 'Prepare the dropdown menu of the repository',
  'Order the list by date', 'Add the mandatory fields', 'Read the book about design', 'Close the window', 'Add an email field to the form', 'Draw the relationship between the tables', 'Fix the skill level of the player', 'Add a shipping address',
  'Check that it is done', 'Improve the online help', 'Add a cancel button', 'Build it for production', 'Write the reply as a draft', 'Make a public class', 'Load the user from the database',
  'Aggiungi un avviso alla pagina', 'Avvisami quando hai finito', 'Notify me when it is done', 'Aggiungi una notifica per gli errori', 'Scrivi a mano la tabella', 'Scrivi al termine un riassunto', 'Add the list of the subscribers to the page', 'Scrivi i test per il client',
  'Aggiungi la pagina di iscrizione', 'Chiama la funzione nel posto giusto', 'Write the result to a file', 'Write to the log', 'Mostra le informazioni del cliente', 'Tell me how it works', 'Write the guide for the users',
];

test('what does not come back asks for a click, in the words of the step or in what a session is asked, whatever the model said', () => {
  const quiet = [];
  for (const [kind, texts] of Object.entries(RISKY)) {
    for (const text of texts) {
      if (!risksOf(['adds'], [text]).includes(kind)) quiet.push(`${kind}: ${text}`);
      if (!risksOf(['reads'], ['Chiedi a una sessione', `Prima guarda il codice.\n\n- ${text}.\n- Poi fai i test`]).includes(kind)) quiet.push(`${kind}, in a session: ${text}`);
    }
  }
  assert.deepEqual(quiet, []);
});

test('what people ask for every day does not', () => {
  assert.deepEqual(EVERY_DAY.map(text => [text, risksOf(['adds'], [text])]).filter(([, risks]) => risks.length), []);
});

test('each kind that was said or found is there once, and a step nobody said anything of is not known', () => {
  assert.deepEqual(risksOf(['publishes', 'deletes'], ['Cancellalo e invialo', 'Spostalo']), ['deletes', 'moves', 'publishes']);
  assert.deepEqual([risksOf([], ['Guarda']), risksOf([], []), risksOf(['reads'], [])], [['unsure'], ['unsure'], []]);
});
