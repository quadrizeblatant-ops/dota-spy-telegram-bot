import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';

const loadDeck = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const games = [
  {
    id: 'dota2',
    name: 'Dota 2',
    modes: [
      { id: 'items', name: 'Предметы', subject: 'предмет', entries: loadDeck('./items.json') },
      { id: 'heroes', name: 'Герои', subject: 'герой', entries: loadDeck('./heroes.json') },
    ],
  },
];
const playerCounts = Array.from({ length: 10 }, (_, index) => index + 3);

const button = (text, action) => ({ text, action });
const player = (index) => `Игрок ${index + 1}`;

export const setup = { phase: 'setup' };

export function mainMenu(game = setup, description) {
  let resume = game.phase === 'menu' ? game.resume : game;
  if (resume.phase === 'result') resume = setup;
  if (resume.phase === 'role') resume = { ...resume, phase: 'pass-role' };
  return { phase: 'menu', resume, description };
}

function newRound({ selectedGame, mode }, count) {
  return {
    phase: 'pass-role', selectedGame, mode, count,
    word: mode.entries[randomInt(mode.entries.length)],
    spy: randomInt(count), current: 0,
  };
}

export function advance(game, action) {
  if (action === 'setup') return setup;
  const [move, value] = action.split('.');

  switch (game.phase) {
    case 'menu':
      if (move === 'resume') return game.resume;
      break;
    case 'setup': {
      const selectedGame = move === 'game' ? games.find(({ id }) => id === value) : null;
      if (selectedGame) return { phase: 'modes', selectedGame };
      break;
    }
    case 'modes': {
      const mode = move === 'mode' ? game.selectedGame.modes.find(({ id }) => id === value) : null;
      if (mode) return { phase: 'players', selectedGame: game.selectedGame, mode };
      break;
    }
    case 'players':
      if (move === 'modes') return { phase: 'modes', selectedGame: game.selectedGame };
      if (move === 'count' && playerCounts.includes(Number(value))) return newRound(game, Number(value));
      break;
    case 'pass-role':
      if (move === 'reveal') return { ...game, phase: 'role' };
      break;
    case 'role':
      if (move === 'hide') {
        if (game.current + 1 === game.count) return { ...game, phase: 'discussion' };
        return { ...game, phase: 'pass-role', current: game.current + 1 };
      }
      break;
    case 'discussion':
      if (move === 'reveal-spy') return { ...game, phase: 'spy-revealed' };
      break;
    case 'spy-revealed':
      if (move === 'reveal-answer') return { ...game, phase: 'result' };
      break;
    case 'result':
      if (move === 'again') return newRound(game, game.count);
      if (move === 'players') return { phase: 'players', selectedGame: game.selectedGame, mode: game.mode };
      if (move === 'modes') return { phase: 'modes', selectedGame: game.selectedGame };
      break;
  }
  return null;
}

export function screen(game) {
  switch (game.phase) {
    case 'menu': {
      const fromSetup = ['setup', 'modes', 'players'].includes(game.resume.phase);
      return {
        text: game.description?.trim() || '🕵️ SpyGame — игра для компании\n\nОдин из вас — шпион. Остальные знают секретное слово. Передавайте телефон по кругу, открывайте роли и задавайте друг другу вопросы.\n\n🎮 Dota 2 — предметы и герои\n📱 Один телефон, 3–12 игроков',
        rows: [[button(fromSetup ? 'Начать игру' : 'Вернуться к игре', 'resume')]],
      };
    }
    case 'setup':
      return {
        text: '🕵️ SpyGame\n\nВыберите игру',
        rows: games.map(({ name, id }) => [button(name, `game.${id}`)]),
      };
    case 'modes':
      return {
        text: `${game.selectedGame.name}\n\nЧто будем угадывать?`,
        rows: [
          ...game.selectedGame.modes.map(({ name, id }) => [button(name, `mode.${id}`)]),
          [button('К выбору игры', 'setup')],
        ],
      };
    case 'players':
      return {
        text: `${game.selectedGame.name} · ${game.mode.name}\n\nСядьте по кругу и договоритесь, кто будет игроком №1.\n\nСколько вас?`,
        rows: [
          ...[playerCounts.slice(0, 5), playerCounts.slice(5)].map((counts) =>
            counts.map((count) => button(String(count), `count.${count}`))),
          [button('К выбору режима', 'modes')],
        ],
      };
    case 'pass-role':
      return {
        text: `${player(game.current)} из ${game.count}\n\nПередайте телефон этому игроку. Открывай роль, когда остальные отвернутся.`,
        rows: [[button('Открыть роль', 'reveal')]],
      };
    case 'role':
      return {
        text: game.current === game.spy
          ? `🕵️ Ты шпион. Попробуй вычислить, какой ${game.mode.subject} загадали, по ответам остальных.`
          : `🛡️ Загаданный ${game.mode.subject}\n\n${game.word}\n\nЗадавай вопросы так, чтобы шпиону было сложно угадать ответ.`,
        rows: [[button(game.current + 1 === game.count ? 'Скрыть и начать обсуждение' : 'Скрыть и передать телефон', 'hide')]],
      };
    case 'discussion':
      return {
        text: '💬 Обсуждение\n\nЗадавайте друг другу вопросы вслух. Начинает игрок №1. Обсудите подозрения и решите, кого считаете шпионом.',
        rows: [[button('Раскрыть шпиона', 'reveal-spy')]],
      };
    case 'spy-revealed':
      return {
        text: `🕵️ Шпион — игрок №${game.spy + 1}.`,
        rows: [[button('Показать ответ', 'reveal-answer')]],
      };
    case 'result':
      return {
        text: `Итоги раунда\n\nШпион — игрок №${game.spy + 1}.\nЗагаданный ${game.mode.subject} — ${game.word}.`,
        rows: [
          [button('Ещё раунд', 'again')],
          [button('Изменить число игроков', 'players'), button('Сменить режим', 'modes')],
        ],
      };
  }
}
