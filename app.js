/* compatibility shim: older cached HTML still asks for ./app.js.
   The real app lives in app-v12.js — this file only forwards to it. */
import './app-v12.js';
