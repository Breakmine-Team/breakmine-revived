import { BlockRegistry } from '../client/world/block/BlockRegistry.js';

function normalizeTargetId(target) {
    if (typeof target !== 'string') return null;
    let id = target.trim().toLowerCase();
    if (!id) return null;
    if (!id.includes(':')) id = `${BlockRegistry.DEFAULT_NAMESPACE}:${id}`;
    return id;
}

function isHookDefinition(value) {
    return value !== null && typeof value === 'object'
        && (typeof value.before === 'function' || typeof value.around === 'function' || typeof value.after === 'function');
}

function isMethodDefinition(value) {
    return typeof value === 'function' || isHookDefinition(value);
}

function normalizeDefinition(definition) {
    if (typeof definition === 'function') {
        return { callback: definition, properties: {}, methods: {} };
    }
    if (!definition || typeof definition !== 'object') {
        return { callback: null, properties: {}, methods: {} };
    }

    const properties = {};
    const methods = {};

    if (definition.properties && typeof definition.properties === 'object') {
        Object.assign(properties, definition.properties);
    }
    if (definition.methods && typeof definition.methods === 'object') {
        for (const [key, value] of Object.entries(definition.methods)) {
            methods[key] = value;
        }
    }

    for (const [key, value] of Object.entries(definition)) {
        if (key === 'properties' || key === 'methods' || key === 'modId') continue;
        if (isMethodDefinition(value)) {
            methods[key] = value;
        } else {
            properties[key] = value;
        }
    }

    return { callback: null, properties, methods };
}

function wrapMethod(originalFn, hooks) {
    if (typeof hooks === 'function' || !isHookDefinition(hooks)) {
        return hooks;
    }

    return function (...args) {
        if (typeof hooks.before === 'function') {
            hooks.before.call(this, args);
        }

        let result;
        if (typeof hooks.around === 'function') {
            result = hooks.around.call(this, originalFn ? originalFn.bind(this) : () => {}, ...args);
        } else if (typeof originalFn === 'function') {
            result = originalFn.apply(this, args);
        }

        if (typeof hooks.after === 'function') {
            const afterResult = hooks.after.call(this, result, args);
            if (afterResult !== undefined) result = afterResult;
        }

        return result;
    };
}

export class RegistryMixinManager {
    constructor(kind, label = kind) {
        this.kind = kind;
        this.label = label;
        this.pending = [];
        this.applied = [];
    }

    queue(target, definition, modId = null, options = {}) {
        const targetId = normalizeTargetId(target);
        if (!targetId) {
            throw new Error(`${this.label}Mixin needs a valid target id.`);
        }
        if (!definition) {
            throw new Error(`${this.label}Mixin needs a mixin definition.`);
        }

        const normalized = normalizeDefinition(definition);
        const entry = {
            kind: this.kind,
            label: this.label,
            targetId,
            definition,
            normalized,
            modId: modId || null,
            options,
            applied: false,
            records: [],
            callbackRun: false
        };

        this.pending.push(entry);
        return entry;
    }

    _resolve(targetId) {
        const block = BlockRegistry.get(targetId);
        if (!block) return null;
        return block;
    }

    _matchesKind(block) {
        const isItem = typeof block.isItem === 'function' && block.isItem() === true;
        if (this.kind === 'item') return isItem;
        return !isItem;
    }

    _applyEntry(entry, block) {
        const { callback, properties, methods } = entry.normalized;

        for (const [key, value] of Object.entries(properties)) {
            entry.records.push({
                type: 'property',
                target: block,
                key,
                hadOwn: Object.prototype.hasOwnProperty.call(block, key),
                descriptor: Object.getOwnPropertyDescriptor(block, key)
            });
            block[key] = value;
        }

        for (const [key, hooks] of Object.entries(methods)) {
            const original = block[key];
            const hadOwn = Object.prototype.hasOwnProperty.call(block, key);
            const descriptor = Object.getOwnPropertyDescriptor(block, key);
            const isReplacement = typeof hooks === 'function' || !isHookDefinition(hooks);

            if (isReplacement && typeof hooks !== 'function') {
                console.warn(`[Patchwork] ${this.label}Mixin '${entry.targetId}' method '${key}' is not a function.`);
                continue;
            }
            if (!isReplacement && typeof original !== 'function' && typeof hooks.around !== 'function') {
                console.warn(`[Patchwork] ${this.label}Mixin '${entry.targetId}' method '${key}' does not exist.`);
                continue;
            }

            entry.records.push({
                type: 'method',
                target: block,
                key,
                hadOwn,
                descriptor
            });
            block[key] = wrapMethod(original, hooks);
        }

        if (callback && !entry.callbackRun) {
            entry.callbackRun = true;
            callback(block, entry);
        }

        entry.applied = true;
    }

    _revertEntry(entry) {
        for (let i = entry.records.length - 1; i >= 0; i--) {
            const record = entry.records[i];
            if (record.hadOwn && record.descriptor) {
                Object.defineProperty(record.target, record.key, record.descriptor);
            } else {
                delete record.target[record.key];
            }
        }
        entry.records.length = 0;
        entry.applied = false;
    }

    applyPending() {
        let appliedCount = 0;
        const stillPending = [];

        for (const entry of this.pending) {
            const block = this._resolve(entry.targetId);
            if (!block) {
                stillPending.push(entry);
                continue;
            }
            if (!this._matchesKind(block)) {
                console.warn(`[Patchwork] ${this.label}Mixin target '${entry.targetId}' is not a ${this.kind}.`);
                continue;
            }

            try {
                this._applyEntry(entry, block);
                this.applied.push(entry);
                appliedCount++;
            } catch (err) {
                console.error(`[Patchwork] Failed to apply ${this.label}Mixin to '${entry.targetId}':`, err);
            }
        }

        this.pending = stillPending;
        return appliedCount;
    }

    unapply(handle) {
        if (!handle) return false;

        const pendingIndex = this.pending.indexOf(handle);
        if (pendingIndex !== -1) {
            this.pending.splice(pendingIndex, 1);
            return true;
        }

        const appliedIndex = this.applied.indexOf(handle);
        if (appliedIndex === -1) return false;

        this.applied.splice(appliedIndex, 1);
        this._revertEntry(handle);
        return true;
    }

    release(modId) {
        let count = 0;

        this.pending = this.pending.filter((entry) => {
            if (entry.modId === modId) {
                count++;
                return false;
            }
            return true;
        });

        for (let i = this.applied.length - 1; i >= 0; i--) {
            const entry = this.applied[i];
            if (entry.modId !== modId) continue;
            this._revertEntry(entry);
            this.applied.splice(i, 1);
            count++;
        }

        return count;
    }

    releaseAll() {
        for (let i = this.applied.length - 1; i >= 0; i--) {
            this._revertEntry(this.applied[i]);
        }
        this.applied.length = 0;
        this.pending.length = 0;
    }
}

export function createRegistryMixinApi(manager, modIdGetter, label = null) {
    const resolveModId = (options) => options?.modId || (typeof modIdGetter === 'function' ? modIdGetter() : modIdGetter) || null;
    const api = {
        apply(target, definition, options = {}) {
            return manager.queue(target, definition, resolveModId(options), options);
        },
        patch(target, definition, options = {}) {
            return api.apply(target, definition, options);
        },
        mixin(target, definition, options = {}) {
            return api.apply(target, definition, options);
        },
        modify(target, definition, options = {}) {
            return api.apply(target, definition, options);
        },
        unapply(handle) {
            return manager.unapply(handle);
        },
        get(target) {
            const id = normalizeTargetId(target);
            return id ? BlockRegistry.get(id) : null;
        }
    };

    if (label === 'Block') {
        api.applyTo = api.apply;
    }
    if (label === 'Item') {
        api.applyTo = api.apply;
    }

    return api;
}

export { normalizeTargetId };
