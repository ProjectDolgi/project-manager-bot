"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = exports.ADMIN_TELEGRAM_IDS = void 0;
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
    WEBHOOK_URL: process.env.WEBHOOK_URL || '',
    // Администраторы (подписка не требуется + могут выдавать подписки)
    ADMIN_TELEGRAM_IDS: exports.ADMIN_TELEGRAM_IDS,
    // OpenAI
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
    OPENAI_MODEL: process.env.OPENAI_MODEL || 'gpt-4',
    // Database
    DATABASE_PATH: process.env.DATABASE_PATH || path_1.default.join(process.cwd(), 'data', 'bot.db'),
    // Bot Settings
    ADMIN_CHAT_ID: process.env.ADMIN_CHAT_ID || '',
    SUMMARY_CHAT_ID: process.env.SUMMARY_CHAT_ID || '',
    DAILY_STANDUP_TIME: process.env.DAILY_STANDUP_TIME || '09:00',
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
    // Страница, на которую YooKassa вернёт пользователя после оплаты
    YOOKASSA_RETURN_URL: cleanEnv(process.env.YOOKASSA_RETURN_URL) || 'https://t.me/',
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