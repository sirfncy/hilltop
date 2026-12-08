/** Gemensamma inställningar för anrop till Anthropics API (sammanfattning av dagen, release notes). */

export const ANTHROPIC_MODEL = "claude-opus-5-5";

export const anthropicConfigured = () => Boolean(process.env.ANTHROPIC_API_KEY);
