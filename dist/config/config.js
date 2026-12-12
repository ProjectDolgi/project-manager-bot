"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.ADMIN_TELEGRAM_IDS = exports.DAILY_STANDUP_SETTING_KEY = exports.BOT_USERNAME = void 0;
exports.resolveYooKassaReturnUrl = resolveYooKassaReturnUrl;
exports.isAdminTelegramId = isAdminTelegramId;
const dotenv_1 = __importDefault(require("dotenv"));
const path_1 = __importDefault(require("path"));
dotenv_1.default.config();
/**
 * Чистит значение переменной окружения от случайных пробелов, переносов строк
 * и обрамляющих кавычек, которые часто появляются при вставке в панель хостинга.
 */
function cleanEnv(value) {
    if (!value)
        return '';
    let result = value.trim();
    if ((result.startsWith('"') && result.endsWith('"')) ||
        (result.startsWith("'") && result.endsWith("'"))) {
        result = result.slice(1, -1).trim();
    }
    return result;
}
// Telegram ID администраторов, которым подписка не требуется и которые
// могут выдавать/отзывать подписки другим пользователям.
const DEFAULT_ADMIN_TELEGRAM_IDS = ['6433905414'];
// Имя бота — используется для ссылки возврата после оплаты.
const DEFAULT_BOT_USERNAME = 'ProjectDolgi_bot';
function normalizeBotUsername(value) {
    const raw = cleanEnv(value)
        .replace(/^@/, '')
        .replace(/^https?:\/\/t\.me\//i, '')
        .replace(/\/+$/, '');
    return raw || DEFAULT_BOT_USERNAME;
}
exports.BOT_USERNAME = normalizeBotUsername(process.env.BOT_USERNAME);
// Ключ настройки в БД: включён ли автоматический Daily Standup
exports.DAILY_STANDUP_SETTING_KEY = 'daily_standup_enabled';
/**
 * Приводит YOOKASSA_RETURN_URL к ссылке на нашего бота.
 * Если в переменной случайно указан личный профиль (например,
 * https://t.me/Tryagaindeer) или пустая ссылка https://t.me/,
 * пользователь после оплаты должен вернуться в бота @ProjectDolgi_bot.
 * Ссылки на сторонние сайты оставляем без изменений.
 */
function resolveYooKassaReturnUrl(value, botUsername) {
    const botUrl = `https://t.me/${botUsername}`;
    const raw = cleanEnv(value);
    if (!raw) {
        return botUrl;
    }
    let candidate = raw;
    if (candidate.startsWith('@')) {
        candidate = `https://t.me/${candidate.slice(1)}`;
    }
    else if (/^[A-Za-z0-9_]+$/.test(candidate)) {
        // Просто имя пользователя без схемы
        candidate = `https://t.me/${candidate}`;
    }
    try {
        const url = new URL(candidate);
        if (url.hostname === 't.me' || url.hostname === 'telegram.me') {
            // Для Telegram всегда возвращаем в нашего бота, даже если в переменной
            // случайно указан личный профиль.
            return botUrl;
        }
    }
    catch {
        return botUrl;
    }
    return raw;
}
function parseAdminTelegramIds(value) {
    const raw = cleanEnv(value);
    if (!raw) {
        return [...DEFAULT_ADMIN_TELEGRAM_IDS];
    }
    const ids = raw
        .split(/[\s,;]+/)
        .map((item) => cleanEnv(item).replace(/^@/, ''))
        .filter(Boolean);
    return ids.length > 0 ? ids : [...DEFAULT_ADMIN_TELEGRAM_IDS];
}
exports.ADMIN_TELEGRAM_IDS = parseAdminTelegramIds(process.env.ADMIN_TELEGRAM_IDS);
// OpenAI / OpenRouter. OpenRouter работает через тот же SDK, но с другим
// base URL и моделью вида "openai/gpt-4o-mini".
const OPENAI_BASE_URL = cleanEnv(process.env.OPENAI_BASE_URL) || 'https://api.openai.com/v1';
const OPENAI_MODEL = cleanEnv(process.env.OPENAI_MODEL) ||
    (/openrouter\.ai/i.test(OPENAI_BASE_URL) ? 'openai/gpt-4o-mini' : 'gpt-4o-mini');
/**
 * Проверяет, является ли Telegram ID администратором.
 * Администраторам подписка не нужна, и они могут управлять подписками других.
 */
function isAdminTelegramId(telegramId) {
    if (telegramId === null || telegramId === undefined) {
        return false;
    }
    return exports.ADMIN_TELEGRAM_IDS.includes(String(telegramId).trim());
}
exports.config = {
    // Telegram Bot
    BOT_TOKEN: process.env.BOT_TOKEN || '',
    BOT_USERNAME: exports.BOT_USERNAME,
    WEBHOOK_URL: process.env.WEBHOOK_URL || '',
    // Администраторы (подписка не требуется + могут выдавать подписки)
    ADMIN_TELEGRAM_IDS: exports.ADMIN_TELEGRAM_IDS,
    // OpenAI / OpenRouter
    OPENAI_API_KEY: cleanEnv(process.env.OPENAI_API_KEY),
    OPENAI_BASE_URL,
    OPENAI_MODEL,
    // Database
    DATABASE_PATH: process.env.DATABASE_PATH || path_1.default.join(process.cwd(), 'data', 'bot.db'),
    // Bot Settings
    ADMIN_CHAT_ID: process.env.ADMIN_CHAT_ID || '',
    SUMMARY_CHAT_ID: process.env.SUMMARY_CHAT_ID || '',
    DAILY_STANDUP_TIME: process.env.DAILY_STANDUP_TIME || '09:00',
    // Автоматический Daily Standup можно выключить командой /standup_off.
    // Это значение используется как значение по умолчанию до первой команды.
    DAILY_STANDUP_ENABLED: cleanEnv(process.env.DAILY_STANDUP_ENABLED) !== 'false',
    TIMEZONE: process.env.TIMEZONE || 'Europe/Moscow',
    // External Integrations (опционально)
    JIRA_URL: process.env.JIRA_URL || '',
    JIRA_TOKEN: process.env.JIRA_TOKEN || '',
    GITHUB_TOKEN: process.env.GITHUB_TOKEN || '',
    // Payment Configuration
    PAYMENT_PROVIDER_TOKEN: process.env.PAYMENT_PROVIDER_TOKEN || '',
    // YooKassa (https://yookassa.ru/developers/api)
    YOOKASSA_SHOP_ID: cleanEnv(process.env.YOOKASSA_SHOP_ID),
    YOOKASSA_SECRET_KEY: cleanEnv(process.env.YOOKASSA_SECRET_KEY),
    // Базовый URL API (переопределяется в тестах)
    YOOKASSA_API_URL: cleanEnv(process.env.YOOKASSA_API_URL) || 'https://api.yookassa.ru/v3',
    // Страница, на которую YooKassa вернёт пользователя после оплаты.
    // Для Telegram-ссылок всегда приводим к боту @ProjectDolgi_bot.
    YOOKASSA_RETURN_URL: resolveYooKassaReturnUrl(process.env.YOOKASSA_RETURN_URL, exports.BOT_USERNAME),
    // agent_id нужен для фискальных чеков (самозанятые / агенты)
    YOOKASSA_AGENT_ID: cleanEnv(process.env.YOOKASSA_AGENT_ID),
    // Чеки по 54-ФЗ выключены по умолчанию, т.к. требуют email/телефон покупателя
    YOOKASSA_SEND_RECEIPT: cleanEnv(process.env.YOOKASSA_SEND_RECEIPT) === 'true',
    YOOKASSA_RECEIPT_EMAIL: cleanEnv(process.env.YOOKASSA_RECEIPT_EMAIL),
    YOOKASSA_RECEIPT_PHONE: cleanEnv(process.env.YOOKASSA_RECEIPT_PHONE),
    // Сохранение карты для автопродления. Включать только если магазин поддерживает recurring-платежи!
    YOOKASSA_SAVE_PAYMENT_METHOD: cleanEnv(process.env.YOOKASSA_SAVE_PAYMENT_METHOD) === 'true',
    // Ставка НДС: 1 = без НДС
    YOOKASSA_VAT_CODE: parseInt(process.env.YOOKASSA_VAT_CODE || '1', 10),
    // Код системы налогообложения (1 = общая, 2 = УСН доход, ...)
    YOOKASSA_TAX_SYSTEM_CODE: parseInt(process.env.YOOKASSA_TAX_SYSTEM_CODE || '2', 10),
    // Subscription Settings
    TRIAL_DAYS: parseInt(process.env.TRIAL_DAYS || '1', 10),
    MONTHLY_PRICE: parseInt(process.env.MONTHLY_PRICE || '390', 10),
    YEARLY_PRICE: parseInt(process.env.YEARLY_PRICE || '3500', 10),
    // App Settings
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: parseInt(process.env.PORT || '3000', 10)
};
//# sourceMappingURL=config.js.map