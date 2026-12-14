import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { bikeControl } from "./scripts/bikecontrol";

export default defineConfig({ plugins: [react(), bikeControl()] });