import { common } from "./common";
import { projects } from "./projects";
import { tasks } from "./tasks";
import { time } from "./time";
import { support } from "./support";
import { billing } from "./billing";
import { fortnox } from "./fortnox";
import { prospects } from "./prospects";

import { core } from "./core";

// Alla engelska texter: grundlistan i core.ts plus listorna per område
export const en: Record<string, string> = { ...common, ...projects, ...tasks, ...time, ...support, ...billing, ...fortnox, ...prospects, ...core };
