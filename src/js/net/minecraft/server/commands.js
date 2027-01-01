import CommandHandler from '../client/command/CommandHandler.js';
import CommandRegistry from '../client/command/CommandRegistry.js';
import Logger from './logger.js';
import { sendChatMessageToPlayer, createCommandContext, syncCommandState } from './CommandContext.js';
import { getPlayers, isOp, isSuperOp, savePlayerData, loadPlayerData, normalizeInventoryState, findPlayerByUsername } from './players.js';
import { sendResetWorldPacket, sendRespawn, sendWorldInfo, sendServerRules, sendServerMods, sendChunks, sendSpawnPosition, sendPlayerPositionLook, createDisconnectPacket, sendChatMessage, formatServerMessage } from './packets.js';
import { banPlayer, unban as unbanPlayer, parseDuration, formatDuration, describeBan } from './bans.js';
import { reloadServerSideMods } from './ServerModLoader.js';
import { initWorld, saveWorld, getCurrentWorldName, getSpawnPosition, getWorldDir } from './world.js';
import { listRagdolls, clearRagdolls, saveRagdolls } from './ragdolls.js';
import { listMutts, clearMutts, saveMutts } from './mutts.js';
import { listContraptions, clearContraptions, saveContraptions } from './contraptions.js';
import { setWeatherState } from './weather.js';
import { WEATHER_CLEAR, WEATHER_RAIN, WEATHER_THUNDER } from '../util/WeatherConstants.js';
import { cleanupPlayerChunks } from './handlers.js';
import { handleOffGridCommand } from './offgridCommands.js';
import { sendState as sendOffGridState } from './offgrid.js';
import config from './config.js';

const log = Logger;

const commandHandler = new CommandHandler(null);

const OP_ONLY_COMMANDS = new Set([
    'tp', 'gamemode', 'heal', 'give', 'setblock', 'fill', 'place', 'summon', 'util',
    'offgridrenderer', 'ofr', 'ofrclear'
]);

const MODERATION_COMMANDS = new Set(['kick', 'ban', 'tempban', 'unban', 'op', 'deop', 'sop', 'unsop']);

const MODERATION_USAGE = {
    kick: '/kick <player> [reason]',
    ban: '/ban <player> [reason]',
    tempban: '/tempban <player> <time_in_days> [reason]   (30, 4m, 4d, 4w, 4months, 1yr)',
    unban: '/unban <player>',
    op: '/op <player>',
    deop: '/deop <player>',
    sop: '/sop <player>',
    unsop: '/unsop <player>'
};

const VALID_USERNAME = /^[A-Za-z0-9_]{1,32}$/;

function isOpOnlyCommand(name) {
    return OP_ONLY_COMMANDS.has(name) || CommandRegistry.isOpOnly(name);
}

function requireOp(player) {
    if (isOp(player)) {
        return true;
    }
    sendChatMessageToPlayer(player, 'You do not have permission to use this command!');
    return false;
}

function requireSuperOp(player) {
    if (isSuperOp(player)) {
        return true;
    }
    sendChatMessageToPlayer(player, 'Only super operators can use this command!');
    return false;
}

function handleCommand(player, command) {
    if (typeof command !== 'string' || command.length === 0) {
        return;
    }

    const parts = command.trim().split(/\s+/);
    const cmd = parts[0].toLowerCase().replace(/^\/+/, '');
    const args = parts.slice(1);

    if (MODERATION_COMMANDS.has(cmd)) {
        handleModerationCommand(player, cmd, args);
        return;
    }

    if (cmd === 'server' || cmd === 'world') {
        handleServer(player, args);
        return;
    }

    if (cmd === 'offgridrenderer' || cmd === 'ofr' || cmd === 'ofrclear') {
        handleOffGridCommand(player, cmd, args);
        return;
    }

    if (cmd === 'weather') {
        handleWeatherCommand(player, args);
        return;
    }

    if (cmd === 'cleanup') {
        handleCleanup(player);
        return;
    }

    if (cmd === 'time' && (args[0] === 'set' || args[0] === 'add') && !requireOp(player)) {
        return;
    }
    if (isOpOnlyCommand(cmd) && !requireOp(player)) {
        return;
    }

    if (!commandHandler.hasCommand(cmd)) {
        if (player.mods && player.mods.length > 0) {
            const names = player.mods.map(mod => mod.name).join(', ');
            sendChatMessageToPlayer(player, `Unknown command! Type "/help" for help.`);
            return;
        }
    }

    const context = createCommandContext(player, commandHandler);
    commandHandler.minecraft = context;
    try {
        commandHandler.handleCommand(cmd, args);
    } catch (e) {
        log.error('Server', `Command /${cmd} failed: ${e.message}`);
        sendChatMessageToPlayer(player, `Command failed: ${e.message}`);
    }

    syncCommandState(player, context);
}

function handleCleanup(player) {
    if (!requireSuperOp(player)) {
        return;
    }

    const ragdolls = listRagdolls();
    const contraptions = listContraptions();
    const mutts = listMutts();

    for (const peer of getPlayers().values()) {
        if (!peer.ws || peer.ws.readyState !== 1) {
            continue;
        }

        for (const state of ragdolls) {
            peer.ws.send(JSON.stringify({type: 'ragdoll:remove', id: state.id}));
        }
        for (const state of contraptions) {
            peer.ws.send(JSON.stringify({type: 'contraption:remove', id: state.id}));
        }
        for (const state of mutts) {
            peer.ws.send(JSON.stringify({type: 'mutt:remove', id: state.id}));
        }
    }

    clearRagdolls();
    clearContraptions();
    clearMutts();

    const worldDir = getWorldDir(getCurrentWorldName());
    saveRagdolls(worldDir);
    saveContraptions(worldDir);
    saveMutts(worldDir);

    sendChatMessageToPlayer(player, `Removed ${ragdolls.length} `
        + `ragdoll${ragdolls.length === 1 ? '' : 's'} and ${contraptions.length} `
        + `contraption${contraptions.length === 1 ? '' : 's'} and ${mutts.length} `
        + `mutt${mutts.length === 1 ? '' : 's'}.`);
}

function handleWeatherCommand(player, args) {
    if (!requireOp(player)) {
        return;
    }

    const requested = String(args[0] || '').toLowerCase();
    const states = {
        clear: WEATHER_CLEAR,
        rain: WEATHER_RAIN,
        thunder: WEATHER_THUNDER
    };

    if (!Object.prototype.hasOwnProperty.call(states, requested)) {
        sendChatMessageToPlayer(player, 'Usage: /weather <clear|rain|thunder> [duration_seconds]');
        return;
    }

    let durationTicks = 0;
    if (args[1] !== undefined) {
        const seconds = Number(args[1]);
        if (!Number.isFinite(seconds) || seconds < 1 || seconds > 86400) {
            sendChatMessageToPlayer(player, 'Duration must be between 1 and 86400 seconds.');
            return;
        }
        durationTicks = Math.round(seconds * 20);
    }

    setWeatherState(states[requested], durationTicks);
    sendChatMessageToPlayer(player, `Weather set to ${requested}.`);
}

function moderationUsage(player, cmd) {
    sendChatMessageToPlayer(player, `Usage: ${MODERATION_USAGE[cmd]}`);
}

function readReason(args) {
    return args.join(' ').trim().replace(/^["']|["']$/g, '').slice(0, 256);
}



function disconnectPlayer(target, message) {
    if (!target || !target.ws) {
        return false;
    }

    try {
        if (target.ws.readyState === 1) {
            target.ws.send(createDisconnectPacket(message));
        }
        target.ws.close();
        return true;
    } catch (e) {
        log.warn('Server', `Could not disconnect ${target.username}: ${e.message}`);
        return false;
    }
}

function handleModerationCommand(player, cmd, args) {
    if (cmd === 'op' || cmd === 'deop') {
        if (!requireOp(player)) {
            return;
        }
    } else if (!requireSuperOp(player)) {
        return;
    }

    const name = args[0];
    if (!name) {
        moderationUsage(player, cmd);
        return;
    }

    if (!VALID_USERNAME.test(name)) {
        sendChatMessageToPlayer(player, 'Player names may only contain letters, numbers and underscores.');
        return;
    }

    if (cmd === 'kick') {
        handleKick(player, name, args.slice(1));
    } else if (cmd === 'ban' || cmd === 'tempban') {
        handleBan(player, cmd, name, args.slice(1));
    } else if (cmd === 'unban') {
        handleUnban(player, name);
    } else if (cmd === 'sop' || cmd === 'unsop') {
        handleSuperOp(player, cmd, name);
    } else {
        handleOp(player, cmd, name);
    }
}

function handleKick(player, name, reasonArgs) {
    const target = findPlayerByUsername(name);
    if (!target) {
        sendChatMessageToPlayer(player, `No player called "${name}" is online.`);
        return;
    }

    const reason = readReason(reasonArgs) || 'No reason given';
    const message = [
        'You have been kicked from this server!',
        'Reason: ' + reason,
        'Please stop your behaviour elsewhere a ban may take place.'
    ].join('\n');

    log.info('Server', `${player.username} kicked ${target.username}${reason ? ' (' + reason + ')' : ''}`);
    disconnectPlayer(target, message);
    sendChatMessageToPlayer(player, `Kicked ${target.username}${reason ? ': ' + reason : '.'}`);
}

function handleBan(player, cmd, name, rest) {
    if (String(player.username || '').toLowerCase() === name.toLowerCase()) {
        sendChatMessageToPlayer(player, 'You cannot ban yourself.');
        return;
    }

    let expiresIn = null;
    let reasonArgs = rest;

    if (cmd === 'tempban') {
        const durationArg = rest[0];
        if (!durationArg) {
            moderationUsage(player, cmd);
            return;
        }

        expiresIn = parseDuration(durationArg);
        if (!expiresIn) {
            sendChatMessageToPlayer(player, `"${durationArg}" is not a valid time. Try 30, 4m, 4d, 4w, 4months or 1yr.`);
            return;
        }
        reasonArgs = rest.slice(1);
    }

    const reason = readReason(reasonArgs);
    const entry = banPlayer(name, { reason, by: player.username, expires: expiresIn });
    if (!entry) {
        sendChatMessageToPlayer(player, `Could not ban "${name}".`);
        return;
    }

    const target = findPlayerByUsername(name);
    if (target) {
        disconnectPlayer(target, describeBan(entry));
    }

    const length = entry.expires
        ? 'for ' + formatDuration(entry.expires - Date.now())
        : 'permanently';
    log.info('Server', `${player.username} banned ${name} ${length}${reason ? ' (' + reason + ')' : ''}`);
    sendChatMessageToPlayer(player, `Banned ${entry.name || name} ${length}${reason ? ': ' + reason : '.'}`);
}

function handleUnban(player, name) {
    const removed = unbanPlayer(name);
    if (!removed) {
        sendChatMessageToPlayer(player, `${name} is not banned.`);
        return;
    }

    log.info('Server', `${player.username} unbanned ${removed.name || name}`);
    sendChatMessageToPlayer(player, `Unbanned ${removed.name || name}.`);
}


function withoutName(list, name) {
    const matches = (entry) => String(entry).toLowerCase() === name.toLowerCase();
    return list.filter((entry) => !matches(entry));
}

function handleSuperOp(player, cmd, name) {
    if (config.isEnvSuperOp(name)) {
        sendChatMessageToPlayer(player, cmd === 'sop'
            ? `${name} is already a super operator (set by the SUPER_OPS environment variable).`
            : `${name} is a super operator set by the SUPER_OPS environment variable and cannot be unsop'd here.`);
        return;
    }

    const list = Array.isArray(config.super_op_player_list) ? [...config.super_op_player_list] : [];
    const matches = (entry) => String(entry).toLowerCase() === name.toLowerCase();
    const existing = list.find(matches);
    const target = findPlayerByUsername(existing || name);
    const label = (target && target.username) || existing || name;
    const grant = cmd === 'sop';

    const next = withoutName(list, name);
    if (grant) {
        next.push(existing || name);
    }
    config.super_op_player_list = next;

    try {
        config.writePlayerLists();
    } catch (e) {
        log.error('Server', `Could not save the super op list: ${e.message}`);
        sendChatMessageToPlayer(player, `Could not save the super op list: ${e.message}`);
        return;
    }

    if (grant) {
        sendChatMessageToPlayer(player, `Gave super operator permissions to ${label}.`);
        if (target && target.eid !== player.eid) {
            sendChatMessageToPlayer(target, 'You are now a super operator.');
        }
    } else {
        sendChatMessageToPlayer(player, `Removed super operator permissions from ${label}.`);
        if (target && target.eid !== player.eid) {
            sendChatMessageToPlayer(target, 'You are no longer a super operator.');
        }
    }

    log.info('Server', `${player.username} ${grant ? 'gave' : 'removed'} super op ${grant ? 'to' : 'from'} ${label}`);
}

function handleOp(player, cmd, name) {
    const opList = Array.isArray(config.op_player_list) ? [...config.op_player_list] : [];
    const deopList = Array.isArray(config.deop_player_list) ? [...config.deop_player_list] : [];
    const matches = (entry) => String(entry).toLowerCase() === name.toLowerCase();

    const superOps = Array.isArray(config.super_op_player_list) ? config.super_op_player_list : [];
    if (cmd === 'deop' && (superOps.some(matches) || config.isEnvSuperOp(name))) {
        sendChatMessageToPlayer(player, `${name} is a super operator - use /unsop first.`);
        return;
    }

    const existing = opList.find(matches);
    const label = findPlayerByUsername(existing || name)?.username || existing || name;

    if (cmd === 'op') {
        if (!existing) {
            opList.push(name);
        }
        for (let i = deopList.length - 1; i >= 0; i--) {
            if (matches(deopList[i])) {
                deopList.splice(i, 1);
            }
        }
    } else {
        for (let i = opList.length - 1; i >= 0; i--) {
            if (matches(opList[i])) {
                opList.splice(i, 1);
            }
        }
        if (!deopList.some(matches)) {
            deopList.push(name);
        }
    }

    config.op_player_list = opList;
    config.deop_player_list = deopList;

    try {
        config.writePlayerLists();
    } catch (e) {
        log.error('Server', `Could not save the op list: ${e.message}`);
        sendChatMessageToPlayer(player, `Could not save the op list: ${e.message}`);
        return;
    }

    const target = findPlayerByUsername(name);
    if (cmd === 'op') {
        sendChatMessageToPlayer(player, `Gave operator permissions to ${label}.`);
        if (target && target.eid !== player.eid) {
            sendChatMessageToPlayer(target, 'You are now an operator.');
        }
    } else {
        sendChatMessageToPlayer(player, `Removed operator permissions from ${label}.`);
        if (target && target.eid !== player.eid) {
            sendChatMessageToPlayer(target, 'You are no longer an operator.');
        }
    }

    log.info('Server', `${player.username} ${cmd === 'op' ? 'opped' : 'deopped'} ${label}`);
}

function handleServer(player, args) {
    if (args.length === 0) {
        sendChatMessageToPlayer(player, `Current server: ${getCurrentWorldName()}`);
        return;
    }

    const subCommand = args[0].toLowerCase();

    if (subCommand === 'list') {
        const servers = config.listServers();
        const ports = new Map((process.env.MULTISERVER_PORTS || '')
            .split(',')
            .filter(entry => entry.includes(':'))
            .map(entry => [entry.slice(0, entry.lastIndexOf(':')), entry.slice(entry.lastIndexOf(':') + 1)]));

        sendChatMessageToPlayer(player, 'Available servers:');
        servers.forEach(server => {
            const isCurrent = server === getCurrentWorldName() ? ' (current)' : '';
            const port = ports.has(server) ? ` (port ${ports.get(server)})` : '';
            sendChatMessageToPlayer(player, `- ${server}${port}${isCurrent}`);
        });
        return;
    }

    const serverName = subCommand;

    if (!requireOp(player)) {
        return;
    }

    if (process.env.MULTISERVER_CHILD === '1' && serverName !== getCurrentWorldName()) {
        sendChatMessageToPlayer(player, 'This server runs multiserver; connect to that server\'s own port to play it.');
        return;
    }

    if (serverName === getCurrentWorldName()) {
        sendChatMessageToPlayer(player, `You are already in server "${serverName}"`);
        return;
    }

    const players = getPlayers();
    for (const p of players.values()) {
        if (p.username) {
            savePlayerData(p);
        }
    }

    saveWorld();

    config.reload(serverName);

    reloadServerSideMods();

    initWorld(serverName);

    const spawn = getSpawnPosition();

    for (const p of players.values()) {
        const playerData = loadPlayerData(p.username);
        if (playerData) {
            p.x = typeof playerData.x === 'number' ? playerData.x : spawn.x;
            p.y = typeof playerData.y === 'number' ? playerData.y : spawn.y;
            p.z = typeof playerData.z === 'number' ? playerData.z : spawn.z;
            p.yaw = typeof playerData.yaw === 'number' ? playerData.yaw : 0;
            p.pitch = typeof playerData.pitch === 'number' ? playerData.pitch : 0;
            p.isFlying = playerData.isFlying || false;
            p.gamemode = typeof playerData.gamemode === 'number' ? playerData.gamemode : p.gamemode;
            p.health = typeof playerData.health === 'number' && playerData.health > 0 ? playerData.health : 20;
            p.inventory = normalizeInventoryState(playerData.inventory);
        } else {
            p.x = spawn.x;
            p.y = spawn.y;
            p.z = spawn.z;
            p.yaw = 0;
            p.pitch = 0;
            p.isFlying = false;
            p.health = 20;
            p.inventory = normalizeInventoryState([]);
        }

        cleanupPlayerChunks(p.eid);

        sendResetWorldPacket(p);

        sendRespawn(p, 0);
        sendWorldInfo(p);

        sendServerRules(p);
        sendServerMods(p);

        if (p.ws.readyState === 1) {
            p.ws.send(JSON.stringify({
                type: 'playerState',
                x: p.x,
                y: p.y,
                z: p.z,
                yaw: p.yaw,
                pitch: p.pitch,
                health: p.health,
                gamemode: p.gamemode,
                flying: !!p.isFlying
            }));
            p.ws.send(JSON.stringify({ type: 'inventory', inventory: p.inventory }));
            p.ws.send(JSON.stringify({ type: 'health', health: p.health }));
            p.ws.send(JSON.stringify({ type: 'gamemode', gamemode: p.gamemode, flying: !!p.isFlying }));
        }

        sendChunks(p);

        sendSpawnPosition(p);

        sendPlayerPositionLook(p);

        sendOffGridState(p);
    }
}

export function broadcastConsoleMessage(message) {
    const trimmed = typeof message === 'string' ? message.trim() : '';
    if (trimmed.length === 0) {
        return;
    }

    log.info('Console', `<SERVER> ${trimmed}`);
    sendChatMessage(formatServerMessage(trimmed));
}

export function executeConsoleCommand(command) {
    const trimmed = typeof command === 'string' ? command.trim() : '';
    if (trimmed.length === 0) {
        return;
    }

    const spawn = getSpawnPosition();
    const consolePlayer = {
        isConsole: true,
        ws: null,
        eid: -1,
        username: 'CONSOLE',
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: 0,
        pitch: 0,
        onGround: true,
        dimension: 0,
        gamemode: 1,
        health: 20,
        isFlying: false,
        inventory: normalizeInventoryState([]),
        joinTime: Date.now()
    };

    log.info('Console', `> ${trimmed}`);
    handleCommand(consolePlayer, trimmed);
}

export {
    handleCommand
};
