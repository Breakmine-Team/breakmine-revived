import Block from "../../world/block/Block.js";

export function drawDurabilityBar(ctx, x, y, itemStack) {
    if (!ctx || !itemStack || itemStack.isEmpty()) return;
    const item = Block.getById(itemStack.getType());
    if (!item || typeof item.getDurabilityBar !== 'function') return;

    const bar = item.getDurabilityBar(itemStack);
    if (!bar) return;

    const ratio = Math.max(0, Math.min(1, bar.ratio));
    const left = Math.floor(x);
    const top = Math.floor(y);
    const width = 16;
    const filled = Math.max(1, Math.round(width * ratio));

    ctx.save();
    ctx.fillStyle = ratio > 0.5 ? "#2ee62e" : ratio > 0.25 ? "#e6e62e" : "#e62e2e";
    ctx.fillRect(left, top, filled, 2);
    ctx.restore();
}
