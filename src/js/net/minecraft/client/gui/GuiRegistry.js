const BUILTIN_GUI_IMPORTS = {
    'account': () => import('./screens/GuiAccount.js'),
    'add_server': () => import('./screens/GuiAddServer.js'),
    'alert': () => import('./screens/GuiAlert.js'),
    'capes_screen': () => import('./screens/GuiCapesScreen.js'),
    'chat': () => import('./screens/GuiChat.js'),
    'color_picker': () => import('./screens/GuiColorPicker.js'),
    'connecting': () => import('./screens/GuiConnecting.js'),
    'container': () => import('./screens/GuiContainer.js'),
    'controls': () => import('./screens/GuiControls.js'),
    'create_world': () => import('./screens/GuiCreateWorld.js'),
    'credits': () => import('./screens/GuiCredits.js'),
    'death': () => import('./screens/GuiDeath.js'),
    'direct_connect': () => import('./screens/GuiDirectConnect.js'),
    'disconnected': () => import('./screens/GuiDisconnected.js'),
    'experiments': () => import('./screens/GuiExperiments.js'),
    'functions': () => import('./screens/GuiFunctions.js'),
    'ide': () => import('./screens/GuiIde.js'),
    'ingame_menu': () => import('./screens/GuiIngameMenu.js'),
    'license': () => import('./screens/GuiLicense.js'),
    'loading_integrated_server': () => import('./screens/GuiLoadingIntegratedServer.js'),
    'loading_screen': () => import('./screens/GuiLoadingScreen.js'),
    'main_menu': () => import('./screens/GuiMainMenu.js'),
    'mod_browser': () => import('./screens/GuiModBrowser.js'),
    'mods': () => import('./screens/GuiMods.js'),
    'multiplayer': () => import('./screens/GuiMultiplayer.js'),
    'new_version': () => import('./screens/GuiNewVersion.js'),
    'options': () => import('./screens/GuiOptions.js'),
    'prelaunch': () => import('./screens/GuiPrelaunch.js'),
    'presets': () => import('./screens/GuiPresets.js'),
    'radio': () => import('./screens/GuiRadio.js'),
    'recipe_book': () => import('./screens/GuiRecipeBook.js'),
    'select_world': () => import('./screens/GuiSelectWorld.js'),
    'shader_packs': () => import('./screens/GuiShaderPacks.js'),
    'sign': () => import('./screens/GuiSign.js'),
    'sound': () => import('./screens/GuiSound.js'),
    'sticky_note': () => import('./screens/GuiStickyNote.js'),
    'tab_scroll': () => import('./screens/GuiTabScroll.js'),
    'texture_packs': () => import('./screens/GuiTexturePacks.js'),
    'wait_for_completion': () => import('./screens/GuiWaitForCompletion.js'),
    'yes_no': () => import('./screens/GuiYesNo.js'),
    'container_chest': () => import('./screens/container/GuiContainerChest.js'),
    'container_crafting_table': () => import('./screens/container/GuiContainerCraftingTable.js'),
    'container_creative': () => import('./screens/container/GuiContainerCreative.js'),
    'container_freezer': () => import('./screens/container/GuiContainerFreezer.js'),
    'container_furnace': () => import('./screens/container/GuiContainerFurnace.js'),
    'container_survival': () => import('./screens/container/GuiContainerSurvival.js'),
    'player_inventory': () => import('./screens/container/GuiPlayerInventory.js'),
    'player_texture': () => import('./screens/container/GuiPlayerTexture.js')
};

export function guiIdFromName(name) {
    let value = String(name ?? '').trim();
    if (!value) return '';
    if (/^Gui[A-Z]/.test(value)) value = value.slice(3);
    return value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

export function normalizeGuiId(id, defaultNamespace = 'breakmine') {
    if (typeof id === 'function') {
        return `${defaultNamespace}:${guiIdFromName(id.name)}`;
    }
    let value = String(id ?? '').trim();
    if (!value) return '';
    if (value === '*' || value.toLowerCase() === 'all' || value === '*:*') return '*';
    let namespace = defaultNamespace;
    if (value.includes(':')) {
        const colon = value.indexOf(':');
        namespace = value.slice(0, colon).trim().toLowerCase() || defaultNamespace;
        value = value.slice(colon + 1);
    }
    const local = guiIdFromName(value);
    return local ? `${namespace}:${local}` : '';
}

export function getBuiltinGuiLoader(ids) {
    if (typeof ids !== 'string') return null;
    const normalized = normalizeGuiId(ids);
    if (!normalized || normalized === '*') return null;
    const colon = normalized.indexOf(':');
    const namespace = normalized.slice(0, colon);
    const local = normalized.slice(colon + 1);
    if (namespace !== 'breakmine') return null;
    return BUILTIN_GUI_IMPORTS[local] || null;
}

export async function loadBuiltinGui(ids) {
    const loader = getBuiltinGuiLoader(ids);
    if (!loader) return null;
    try {
        const mod = await loader();
        return mod?.default || null;
    } catch (err) {
        console.error(`[Patchwork] Could not load built-in GUI '${ids}':`, err);
        return null;
    }
}

export { BUILTIN_GUI_IMPORTS };
