"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setupAdminCommands = setupAdminCommands;
const logger_1 = require("../utils/logger");
const escapeMarkdown_1 = require("../utils/escapeMarkdown");
const config_1 = require("../config/config");
function setupAdminCommands(bot, services) {
    const { projectService, subscriptionService, dbService } = services;
    /**
     * Проверяет, что команду выполняет администратор.
     * Администратор — это либо Telegram ID из ADMIN_TELEGRAM_IDS,
     * либо пользователь с ролью admin в базе.
     */
    async function getAdminUser(ctx) {
        const telegramId = ctx.from?.id?.toString() || '';
        if (!telegramId) {
            return null;
        }
        const dbUser = await projectService.getUserByTelegramId(telegramId);
        if ((0, config_1.isAdminTelegramId)(telegramId) || dbUser?.role === 'admin') {
            return dbUser || { telegram_id: telegramId, name: 'admin', role: 'admin' };
        }
        return null;
    }
    /**
     * Ищет пользователя по Telegram ID или @username.
     */
    async function resolveTargetUser(raw) {
        const value = raw.trim().replace(/^@/, '');
        if (!value) {
            return null;
        }
        if (/^\d+$/.test(value)) {
            return projectService.getUserByTelegramId(value);
        }
        const users = await projectService.getAllUsers();
        return (users.find((user) => (user.username || '').toLowerCase() === value.toLowerCase()) || null);
    }
    function formatDate(value) {
        if (!value) {
            return '—';
        }
        const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
        const date = new Date(normalized);
        if (Number.isNaN(date.getTime())) {
            return value;
        }
        return date.toLocaleDateString('ru-RU');
    }
    function daysLeft(value) {
        if (!value) {
            return 0;
        }
        const normalized = value.includes('T') ? value : value.replace(' ', 'T') + 'Z';
        const end = new Date(normalized).getTime();
        if (Number.isNaN(end)) {
            return 0;
        }
        return Math.max(0, Math.ceil((end - Date.now()) / (1000 * 60 * 60 * 24)));
    }
    function describeUser(user) {
        const username = user.username ? ` (@${user.username})` : '';
        return `${user.name}${username}, ID ${user.telegram_id}`;
    }
    // Команда /setrole - изменение роли пользователя
    bot.command('setrole', async (ctx) => {
        try {
            // Проверяем права администратора
            const currentUser = await projectService.getUserByTelegramId(ctx.from?.id.toString() || '');
            if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'project_manager')) {
                await ctx.reply('❌ У вас нет прав для изменения ролей. Только администраторы и проджект менеджеры могут использовать эту команду.');
                return;
            }
            const args = ctx.message.text.split(' ').slice(1);
            if (args.length !== 2) {
                await ctx.reply(`
📝 *Использование команды /setrole*

Формат: \`/setrole @username роль\`

*Доступные роли:*
• \`admin\` - администратор
• \`project_manager\` - проджект менеджер
• \`frontend_developer\` - фронтенд-разработчик
• \`backend_developer\` - бэкэнд-разработчик
• \`designer\` - дизайнер
• \`marketer\` - маркетолог
• \`producer\` - продюсер
• \`psychologist\` - психолог

*Примеры:* 
\`/setrole @dmitriishamanaev frontend_developer\`
\`/setrole DmitriiShamanaev designer\`

💡 *Совет:* Используйте username (никнейм) из Telegram, а не отображаемое имя.
Посмотреть всех участников: /team
        `, { parse_mode: 'Markdown' });
                return;
            }
            let username = args[0];
            const newRole = args[1];
            // Убираем @ если есть
            if (username.startsWith('@')) {
                username = username.substring(1);
            }
            // Получаем всех пользователей для поиска по имени
            const allUsers = await projectService.getAllUsers();
            const targetUser = allUsers.find(user => {
                const userName = user.name.toLowerCase();
                const userUsername = user.username?.toLowerCase() || '';
                const searchName = username.toLowerCase();
                return (
                // Поиск по username (основной способ)
                userUsername === searchName ||
                    // Точное совпадение имени
                    userName === searchName ||
                    // Имя без пробелов
                    userName.replace(/\s+/g, '') === searchName ||
                    // Поиск по части имени
                    userName.includes(searchName) ||
                    // Поиск с заменой пробелов на подчеркивания
                    userName.replace(/\s+/g, '_') === searchName ||
                    // Поиск по telegram_id если передан ID
                    user.telegram_id === username);
            });
            if (!targetUser) {
                await ctx.reply(`❌ Пользователь "${username}" не найден в команде.\n\nИспользуйте /team для просмотра всех участников.`);
                return;
            }
            // Проверяем, что не пытаемся изменить роль самому себе на более низкую
            if (targetUser.telegram_id === ctx.from?.id.toString() && newRole !== 'admin' && currentUser.role === 'admin') {
                await ctx.reply('⚠️ Вы не можете понизить свою собственную роль администратора.');
                return;
            }
            const updatedUser = await projectService.updateUserRole(targetUser.telegram_id, newRole);
            if (updatedUser) {
                const roleEmoji = getRoleEmoji(newRole);
                await ctx.replyWithMarkdown(`
✅ *Роль успешно изменена!*

👤 *Пользователь:* ${(0, escapeMarkdown_1.escapeMarkdown)(updatedUser.name)}
${roleEmoji} *Новая роль:* \`${(0, escapeMarkdown_1.escapeMarkdown)(newRole)}\`

Изменения вступили в силу немедленно.
        `);
                // Уведомляем пользователя о смене роли (если это не тот же человек)
                if (targetUser.telegram_id !== ctx.from?.id.toString()) {
                    try {
                        await bot.telegram.sendMessage(targetUser.telegram_id, `🔄 *Ваша роль в команде изменена*\n\n${roleEmoji} *Новая роль:* \`${(0, escapeMarkdown_1.escapeMarkdown)(newRole)}\`\n\nИзменил: ${(0, escapeMarkdown_1.escapeMarkdown)(currentUser.name)}`, { parse_mode: 'Markdown' });
                    }
                    catch (error) {
                        logger_1.logger.warn('Не удалось отправить уведомление пользователю о смене роли:', error);
                    }
                }
            }
            else {
                await ctx.reply('❌ Ошибка при изменении роли. Попробуйте позже.');
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /setrole:', error);
            if (error instanceof Error && error.message.includes('Недопустимая роль')) {
                await ctx.reply(`❌ ${error.message}`);
            }
            else {
                await ctx.reply('❌ Произошла ошибка при изменении роли.');
            }
        }
    });
    // Команда /promote - быстрое повышение до админа
    bot.command('promote', async (ctx) => {
        try {
            const currentUser = await projectService.getUserByTelegramId(ctx.from?.id.toString() || '');
            if (!currentUser || currentUser.role !== 'admin') {
                await ctx.reply('❌ Только администраторы могут использовать команду /promote.');
                return;
            }
            const args = ctx.message.text.split(' ').slice(1);
            if (args.length !== 1) {
                await ctx.reply('📝 Использование: `/promote @username`\n\nПовышает пользователя до роли администратора.', { parse_mode: 'Markdown' });
                return;
            }
            let username = args[0];
            if (username.startsWith('@')) {
                username = username.substring(1);
            }
            const allUsers = await projectService.getAllUsers();
            const targetUser = allUsers.find(user => {
                const userName = user.name.toLowerCase();
                const userUsername = user.username?.toLowerCase() || '';
                const searchName = username.toLowerCase();
                return (
                // Поиск по username (основной способ)
                userUsername === searchName ||
                    // Поиск по имени
                    userName.replace(/\s+/g, '_') === searchName ||
                    userName.includes(searchName));
            });
            if (!targetUser) {
                await ctx.reply(`❌ Пользователь "${username}" не найден.`);
                return;
            }
            if (targetUser.role === 'admin') {
                await ctx.reply(`ℹ️ Пользователь ${targetUser.name} уже является администратором.`);
                return;
            }
            const updatedUser = await projectService.updateUserRole(targetUser.telegram_id, 'admin');
            if (updatedUser) {
                await ctx.replyWithMarkdown(`
🎉 *Пользователь повышен до администратора!*

👤 *Пользователь:* ${(0, escapeMarkdown_1.escapeMarkdown)(updatedUser.name)}
👑 *Новая роль:* \`admin\`

Теперь ${(0, escapeMarkdown_1.escapeMarkdown)(updatedUser.name)} может управлять ролями других пользователей.
        `);
                // Уведомляем пользователя
                try {
                    await bot.telegram.sendMessage(targetUser.telegram_id, `🎉 *Поздравляем!*\n\nВы повышены до роли администратора!\n👑 Теперь вы можете управлять командой.\n\nПовысил: ${(0, escapeMarkdown_1.escapeMarkdown)(currentUser.name)}`, { parse_mode: 'Markdown' });
                }
                catch (error) {
                    logger_1.logger.warn('Не удалось отправить уведомление о повышении:', error);
                }
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /promote:', error);
            await ctx.reply('❌ Произошла ошибка при повышении пользователя.');
        }
    });
    // Команда /roles - просмотр ролей всех пользователей
    bot.command('roles', async (ctx) => {
        try {
            const currentUser = await projectService.getUserByTelegramId(ctx.from?.id.toString() || '');
            if (!currentUser || (currentUser.role !== 'admin' && currentUser.role !== 'project_manager')) {
                await ctx.reply('❌ У вас нет прав для просмотра ролей.');
                return;
            }
            const users = await projectService.getAllUsers();
            if (users.length === 0) {
                await ctx.reply('В команде пока никого нет.');
                return;
            }
            let message = '👥 *Роли участников команды*\n\n';
            // Группируем по ролям
            const roleGroups = {};
            users.forEach(user => {
                if (!roleGroups[user.role]) {
                    roleGroups[user.role] = [];
                }
                roleGroups[user.role].push(user);
            });
            // Порядок отображения ролей
            const roleOrder = [
                'admin',
                'project_manager',
                'frontend_developer',
                'backend_developer',
                'designer',
                'marketer',
                'producer',
                'psychologist'
            ];
            roleOrder.forEach(role => {
                if (roleGroups[role] && roleGroups[role].length > 0) {
                    const roleEmoji = getRoleEmoji(role);
                    message += `${roleEmoji} *${(0, escapeMarkdown_1.escapeMarkdown)(role)}* (${roleGroups[role].length}):\n`;
                    roleGroups[role].forEach(user => {
                        const usernameDisplay = user.username ? `@${(0, escapeMarkdown_1.escapeMarkdown)(user.username)}` : 'без username';
                        message += `  • ${(0, escapeMarkdown_1.escapeMarkdown)(user.name)} (${usernameDisplay})\n`;
                    });
                    message += '\n';
                }
            });
            message += `*Всего участников:* ${users.length}`;
            await ctx.replyWithMarkdown(message);
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /roles:', error);
            await ctx.reply('❌ Ошибка при получении списка ролей.');
        }
    });
    // Команда /grant - выдать или продлить подписку
    bot.command('grant', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут выдавать подписки.');
                return;
            }
            const args = (ctx.message?.text || '').split(/\s+/).slice(1);
            if (args.length < 2) {
                await ctx.reply('📝 Использование:\n' +
                    '/grant <telegram_id|@username> <monthly|yearly> [дней]\n\n' +
                    'Примеры:\n' +
                    '/grant 123456789 monthly\n' +
                    '/grant @username yearly\n' +
                    '/grant 123456789 monthly 45');
                return;
            }
            const [targetRaw, planRaw, daysRaw] = args;
            const plan = planRaw === 'monthly' || planRaw === 'yearly' ? planRaw : null;
            if (!plan) {
                await ctx.reply('❌ Тариф должен быть monthly или yearly.');
                return;
            }
            let days;
            if (daysRaw !== undefined) {
                days = Number(daysRaw);
                if (!Number.isInteger(days) || days <= 0 || days > 3650) {
                    await ctx.reply('❌ Количество дней должно быть целым числом от 1 до 3650.');
                    return;
                }
            }
            const target = await resolveTargetUser(targetRaw);
            if (!target) {
                await ctx.reply(`❌ Пользователь "${targetRaw}" не найден.\n\n` +
                    'Пользователь должен хотя бы раз выполнить /start в боте.');
                return;
            }
            const subscription = await subscriptionService.grantSubscription(target.id, plan, days);
            const grantedDays = days || (plan === 'yearly' ? 365 : 30);
            await ctx.reply('✅ Подписка выдана\n\n' +
                `👤 Пользователь: ${describeUser(target)}\n` +
                `📦 Тариф: ${plan}\n` +
                `⏳ Добавлено дней: ${grantedDays}\n` +
                `📅 Действует до: ${formatDate(subscription.end_date)} (${daysLeft(subscription.end_date)} дн.)`);
            if (target.telegram_id !== ctx.from?.id?.toString()) {
                try {
                    await bot.telegram.sendMessage(target.telegram_id, '🎁 Вам выдана подписка!\n\n' +
                        `📦 Тариф: ${plan}\n` +
                        `📅 Действует до: ${formatDate(subscription.end_date)} (${daysLeft(subscription.end_date)} дн.)\n\n` +
                        'Проверить статус: /subscription');
                }
                catch (error) {
                    logger_1.logger.warn('Не удалось уведомить пользователя о выдаче подписки:', error);
                }
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /grant:', error);
            await ctx.reply('❌ Не удалось выдать подписку.');
        }
    });
    // Команда /revoke - отозвать подписку
    bot.command('revoke', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут отзывать подписки.');
                return;
            }
            const args = (ctx.message?.text || '').split(/\s+/).slice(1);
            if (args.length !== 1) {
                await ctx.reply('📝 Использование: /revoke <telegram_id|@username>');
                return;
            }
            const target = await resolveTargetUser(args[0]);
            if (!target) {
                await ctx.reply(`❌ Пользователь "${args[0]}" не найден.`);
                return;
            }
            const existing = await subscriptionService.getSubscriptionInfo(target.id);
            if (!existing.subscription) {
                await ctx.reply(`ℹ️ У пользователя ${describeUser(target)} нет подписки.`);
                return;
            }
            await subscriptionService.revokeSubscription(target.id);
            await ctx.reply('✅ Подписка отозвана\n\n' +
                `👤 Пользователь: ${describeUser(target)}\n` +
                '❌ Статус: отменена');
            if (target.telegram_id !== ctx.from?.id?.toString()) {
                try {
                    await bot.telegram.sendMessage(target.telegram_id, '❌ Ваша подписка была отозвана администратором.\n\n' +
                        'Оформить новую: /subscribe');
                }
                catch (error) {
                    logger_1.logger.warn('Не удалось уведомить пользователя об отзыве подписки:', error);
                }
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /revoke:', error);
            await ctx.reply('❌ Не удалось отозвать подписку.');
        }
    });
    // Команда /subinfo - информация о подписке пользователя
    bot.command('subinfo', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут смотреть подписки пользователей.');
                return;
            }
            const args = (ctx.message?.text || '').split(/\s+/).slice(1);
            if (args.length !== 1) {
                await ctx.reply('📝 Использование: /subinfo <telegram_id|@username>');
                return;
            }
            const target = await resolveTargetUser(args[0]);
            if (!target) {
                await ctx.reply(`❌ Пользователь "${args[0]}" не найден.`);
                return;
            }
            const info = await subscriptionService.getSubscriptionInfo(target.id);
            await ctx.reply(`👤 ${describeUser(target)}\n\n` +
                subscriptionService.formatSubscriptionMessage(info));
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /subinfo:', error);
            await ctx.reply('❌ Не удалось получить информацию о подписке.');
        }
    });
    // Команда /removeuser - удалить участника из команды
    bot.command('removeuser', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут удалять участников.');
                return;
            }
            const args = (ctx.message?.text || '').split(/\s+/).slice(1);
            if (args.length !== 1) {
                await ctx.reply('📝 Использование: /removeuser <telegram_id|@username>\n\n' +
                    'Пример: /removeuser @username\n' +
                    'Пример: /removeuser 123456789');
                return;
            }
            const target = await resolveTargetUser(args[0]);
            if (!target) {
                await ctx.reply(`❌ Пользователь "${args[0]}" не найден в команде.`);
                return;
            }
            if (target.telegram_id === ctx.from?.id?.toString()) {
                await ctx.reply('⚠️ Нельзя удалить самого себя.');
                return;
            }
            if (target.role === 'admin') {
                await ctx.reply(`⚠️ Пользователь ${describeUser(target)} — администратор.\n\n` +
                    'Сначала понизьте роль командой /setrole, затем удалите.');
                return;
            }
            const removed = await projectService.removeUser(target.telegram_id);
            if (!removed) {
                await ctx.reply('❌ Не удалось удалить пользователя. Попробуйте позже.');
                return;
            }
            await ctx.reply('✅ Участник удалён из команды\n\n' +
                `👤 ${describeUser(removed)}\n\n` +
                '• задачи остались, но без исполнителя\n' +
                '• подписка и статусы standup удалены\n' +
                '• история платежей сохранена');
            try {
                await bot.telegram.sendMessage(removed.telegram_id, '❌ Вы были удалены из команды администратором.');
            }
            catch (error) {
                logger_1.logger.warn('Не удалось уведомить удалённого пользователя:', error);
            }
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /removeuser:', error);
            await ctx.reply('❌ Не удалось удалить участника.');
        }
    });
    // Команда /standup_off - отключить автоматический Daily Standup
    bot.command('standup_off', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут отключать Daily Standup.');
                return;
            }
            await dbService.setSetting(config_1.DAILY_STANDUP_SETTING_KEY, 'false');
            await ctx.reply('🔕 Автоматический Daily Standup отключён.\n\n' +
                'Больше не будут приходить сообщения в 14:00 и напоминания в 12:00.\n' +
                'Ручной запуск командой /standup продолжит работать.\n\n' +
                'Включить обратно: /standup_on');
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /standup_off:', error);
            await ctx.reply('❌ Не удалось отключить Daily Standup.');
        }
    });
    // Команда /standup_on - включить автоматический Daily Standup
    bot.command('standup_on', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут включать Daily Standup.');
                return;
            }
            await dbService.setSetting(config_1.DAILY_STANDUP_SETTING_KEY, 'true');
            await ctx.reply('🔔 Автоматический Daily Standup включён.\n\n' +
                'Сообщение будет приходить каждый день в 14:00.\n' +
                'Напоминание о незаполненных статусах — по будням в 12:00.\n\n' +
                'Отключить: /standup_off');
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /standup_on:', error);
            await ctx.reply('❌ Не удалось включить Daily Standup.');
        }
    });
    // Команда /standup_status - показать статус автоматического Daily Standup
    bot.command('standup_status', async (ctx) => {
        try {
            const admin = await getAdminUser(ctx);
            if (!admin) {
                await ctx.reply('❌ Только администраторы могут смотреть настройки Daily Standup.');
                return;
            }
            const fallback = config_1.config.DAILY_STANDUP_ENABLED ? 'true' : 'false';
            const value = await dbService.getSetting(config_1.DAILY_STANDUP_SETTING_KEY, fallback);
            const enabled = value === 'true';
            await ctx.reply(`${enabled ? '🔔' : '🔕'} Автоматический Daily Standup: ${enabled ? 'включён' : 'отключён'}\n\n` +
                'Расписание:\n' +
                '• 14:00 — запуск Daily Standup\n' +
                '• 12:00 (пн–пт) — напоминание о незаполненных статусах\n\n' +
                (enabled ? 'Отключить: /standup_off' : 'Включить: /standup_on'));
        }
        catch (error) {
            logger_1.logger.error('Ошибка в команде /standup_status:', error);
            await ctx.reply('❌ Не удалось получить статус Daily Standup.');
        }
    });
}
function getRoleEmoji(role) {
    const roleEmojis = {
        'admin': '👑',
        'project_manager': '📊',
        'frontend_developer': '🎨',
        'backend_developer': '⚙️',
        'designer': '🎭',
        'marketer': '📈',
        'producer': '🎬',
        'psychologist': '🧠'
    };
    return roleEmojis[role] || '👤';
}
//# sourceMappingURL=admin.commands.js.map