"use client";
import { useState } from "react";

export default function PasswordField({disabled}: {disabled: boolean}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="login-field">
      <label htmlFor="sansa-password">Senha</label>
      <div className="login-password">
        <input id="sansa-password" name="senha" type={visible ? "text" : "password"} autoComplete="current-password" required disabled={disabled} />
        <button type="button" className="login-reveal" aria-controls="sansa-password" aria-pressed={visible} disabled={disabled} onClick={() => setVisible(!visible)}>
          {visible ? "Ocultar" : "Mostrar"}
        </button>
      </div>
    </div>
  );
}
