import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { swiftClick } from "./scripts/swift-click";

export default defineConfig({ plugins: [react(), swiftClick()] });