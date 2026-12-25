import "@fontsource-variable/schibsted-grotesk";
import "@fontsource-variable/jetbrains-mono";
import "./lab.css";
import { render } from "preact";
import { App } from "./ui/App";

if (location.search) history.replaceState(null, "", `${location.pathname}${location.hash}`);

const place = document.getElementById("app");
if (place) render(<App />, place);
