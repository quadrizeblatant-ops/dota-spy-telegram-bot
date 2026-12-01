import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { advance, mainMenu, screen, setup } from './game.mjs';

class TelegramError extends Error {
  constructor(method, result, status) {
    super(`${method}: ${result?.description ?? `HTTP ${status}`}`);
    this.code = result?.error_code ?? status;
    this.retryAfter = result?.parameters?.retry_after;
  }
}

function telegramApi(token) {
  return async (method, body = {}, timeout = 8_000) => {
    let response;
    try {
      response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new Error(`${method}: не удалось связаться с Telegram`);
    }
    const result = await response.json().catch(() => null);
    if (!result?.ok) throw new TelegramError(method, result, response.status);
    return result.result;
  };
}

export function createUpdateHandler(api) {
  const sessions = new Map();

  async function show(chatId, game, messageId) {
    const revision = randomBytes(8).toString('hex');
    const { text, rows } = screen(game);
    const content = {
      chat_id: chatId,
      text,
      reply_markup: {
        inline_keyboard: rows.map((row) => row.map(({ text, action }) => ({
          text, callback_data: `${revision}:${action}`,
        }))),
      },
    };

    if (messageId) {
      await api('editMessageText', { ...content, message_id: messageId });
    } else {
      const message = await api('sendMessage', { ...content, protect_content: true });
      messageId = message.message_id;
    }
    sessions.set(chatId, { game, revision, messageId });
  }

  async function showInChat(chatId, game, messageId) {
    if (messageId) {
      try {
        await show(chatId, game, messageId);
        return;
      } catch (error) {
        if (error.code !== 400 || !error.message.includes('message to edit not found')) throw error;
      }
    }
    await show(chatId, game);
  }

  return async function handle(update) {
    const query = update.callback_query;
    if (query) {
      const message = query.message;
      let feedback;
      try {
        if (message?.chat.type !== 'private' || query.from.id !== message.chat.id || !query.data) return;
        const chatId = message.chat.id;
        const session = sessions.get(chatId);
        const [revision, action] = query.data.split(':');
        if (!session) {
          await show(chatId, setup, message.message_id);
          feedback = 'Бот перезапустился. Начните новый раунд.';
          return;
        }
        if (session.messageId !== message.message_id) {
          await api('editMessageText', {
            chat_id: chatId, message_id: message.message_id, text: 'Этот раунд завершён.',
            reply_markup: { inline_keyboard: [] },
          });
          feedback = 'Продолжайте игру в новом сообщении.';
          return;
        }
        const next = session.revision === revision && action
          ? advance(session.game, action)
          : null;
        if (next) {
          await show(chatId, next, message.message_id);
        } else {
          feedback = 'Этот экран уже сменился.';
        }
      } catch (error) {
        feedback = 'Экран не обновился. Попробуйте ещё раз или отправьте /start.';
        throw error;
      } finally {
        await api('answerCallbackQuery', { callback_query_id: query.id, text: feedback })
          .catch(() => {});
      }
      return;
    }

    const message = update.message;
    if (message?.chat.type !== 'private') return;
    const command = message.text?.split(/\s/, 1)[0].split('@', 1)[0];
    const chatId = message.chat.id;
    const session = sessions.get(chatId);
    if (command === '/menu') {
      const description = await api('getMyDescription', {}, 3_000).catch(() => null);
      await showInChat(chatId, mainMenu(session?.game, description?.description), session?.messageId);
    } else if (command === '/start' || command === '/cancel') {
      const game = command === '/cancel' ? setup : session?.game ?? setup;
      await showInChat(chatId, game, session?.messageId);
    }
  };
}

async function main() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !/^\d+:[\w-]+$/.test(token)) {
    throw new Error('Укажите токен в переменной TELEGRAM_BOT_TOKEN. См. README.md.');
  }

  const api = telegramApi(token);
  const bot = await api('getMe');
  console.log(`@${bot.username} запущен. Откройте личный чат и отправьте /start.`);
  const handle = createUpdateHandler(api);
  let offset;
  let failures = 0;

  while (true) {
    try {
      const updates = await api('getUpdates', {
        offset, timeout: 25, allowed_updates: ['message', 'callback_query'],
      }, 35_000);
      failures = 0;
      for (const update of updates) {
        try {
          await handle(update);
        } catch (error) {
          console.error(error.message);
          if (error.retryAfter) await delay(error.retryAfter * 1000);
        }
        offset = update.update_id + 1;
      }
    } catch (error) {
      if (error.code === 409) {
        throw new Error('Telegram отклонил запуск. Остановите другую копию бота или удалите активный webhook.');
      }
      if (error.code === 401) throw error;
      console.error(error.message);
      failures += 1;
      await delay((error.retryAfter ?? Math.min(2 ** failures, 30)) * 1000);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
