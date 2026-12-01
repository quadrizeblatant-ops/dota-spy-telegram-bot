import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';

const items = JSON.parse(readFileSync(new URL('./items.json', import.meta.url), 'utf8'));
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

function newRound(count) {
  const deck = [...items];
  for (let index = 0; index < 8; index += 1) {
    const swap = randomInt(index, deck.length);
    [deck[index], deck[swap]] = [deck[swap], deck[index]];
  }
  const choices = deck.slice(0, 8);
  return {
    phase: 'pass-role', count, choices,
    item: choices[randomInt(choices.length)],
    spy: randomInt(count), current: 0,
  };
}

function finish(game, reason, spyWins) {
  return { ...game, phase: 'result', reason, spyWins };
}

export function advance(game, action) {
  if (action === 'setup') return setup;
  const [move, value] = action.split('.');
  const index = Number(value);

  switch (game.phase) {
    case 'menu':
      if (move === 'resume') return game.resume;
      break;
    case 'setup':
      if (move === 'count' && playerCounts.includes(index)) return newRound(index);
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
      if (move === 'caught') return { ...game, phase: 'guess' };
      if (move === 'escaped') return finish(game, 'Шпион остался незамеченным.', true);
      break;
    case 'guess':
      if (move === 'guess' && Number.isInteger(index) && game.choices[index]) {
        const guess = game.choices[index];
        return finish(game, `Шпион выбрал ${guess}.`, guess === game.item);
      }
      break;
    case 'result':
      if (move === 'again') return newRound(game.count);
      break;
  }
  return null;
}

export function screen(game) {
  switch (game.phase) {
    case 'menu':
      return {
        text: game.description?.trim() || '🕵️ Шпион в лавке\n\nБлинк, БКБ или рапира? Один из вас — шпион. Остальные знают, какой предмет из Dota 2 загадала лавка.\n\nПередавайте телефон по кругу, открывайте роли и задавайте друг другу вопросы. Если шпиона вычислят, у него будет одна попытка угадать предмет.\n\n📱 Один телефон на компанию\n👥 От 3 до 12 игроков',
        rows: [[button(game.resume.phase === 'setup' ? 'Начать игру' : 'Вернуться к игре', 'resume')]],
      };
    case 'setup':
      return {
        text: '🕵️ Шпион по предметам Dota 2\n\nСядьте по кругу и договоритесь, кто будет игроком №1. Передавайте телефон по кругу, чтобы каждый посмотрел свою роль.\n\nСколько вас?',
        rows: [playerCounts.slice(0, 5), playerCounts.slice(5)].map((counts) =>
          counts.map((count) => button(String(count), `count.${count}`))),
      };
    case 'pass-role':
      return {
        text: `${player(game.current)} из ${game.count}\n\nПередайте телефон этому игроку. Открывай роль, когда остальные отвернутся.`,
        rows: [[button('Открыть роль', 'reveal')]],
      };
    case 'role':
      return {
        text: game.current === game.spy
          ? '🕵️ Ты шпион. Попробуй вычислить предмет по ответам остальных.'
          : `🛡️ Ты знаешь предмет\n\n${game.item}\n\nЗадавай вопросы о предмете так, чтобы шпиону было сложно его угадать.`,
        rows: [[button(game.current + 1 === game.count ? 'Скрыть и начать обсуждение' : 'Скрыть и передать телефон', 'hide')]],
      };
    case 'discussion':
      return {
        text: '💬 Обсуждение\n\nЗадавайте друг другу вопросы о предмете вслух. Начинает игрок №1. Решите, кого подозреваете, и назовите его номер вслух. Затем раскройте шпиона.',
        rows: [[button('Раскрыть шпиона', 'reveal-spy')]],
      };
    case 'spy-revealed':
      return {
        text: `🕵️ Шпион — игрок №${game.spy + 1}.\n\nЕсли вы вычислили шпиона, передайте ему телефон. У него будет одна попытка угадать предмет.`,
        rows: [[button('Шпиона вычислили', 'caught')], [button('Шпион остался незамеченным', 'escaped')]],
      };
    case 'guess':
      return {
        text: '🕵️ Шпион, какой предмет загадали? У тебя одна попытка.',
        rows: game.choices.map((item, index) => [button(item, `guess.${index}`)]),
      };
    case 'result':
      return {
        text: `${game.spyWins ? '🕵️ Шпион победил' : '🛡️ Команда победила'}\n\n${game.reason}\nШпион — игрок №${game.spy + 1}.\nПредмет — ${game.item}.`,
        rows: [[button('Ещё раунд', 'again'), button('Изменить число игроков', 'setup')]],
      };
  }
}
