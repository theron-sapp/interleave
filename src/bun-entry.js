import { transitions } from "./mount.tsx";
import * as subject from "interleave-target";

globalThis.__startInterleave = () => transitions(subject);
