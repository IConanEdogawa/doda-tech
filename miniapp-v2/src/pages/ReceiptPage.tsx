import { miniApp } from "@tma.js/sdk-react";
import { useNavigate } from "react-router-dom";

import { Glyph } from "../components/Glyph";
import { PageHead } from "../components/PageHead";

/** Prototype "Chekdan xarid": receipts are sent to the Telegram bot chat. */
export function ReceiptPage() {
  const navigate = useNavigate();
  const close = () => {
    try {
      if (miniApp.close.isAvailable()) {
        miniApp.close();
        return;
      }
    } catch {
      // Not inside Telegram — fall back to the orders list.
    }
    navigate("/tovarlar/orders");
  };
  return (
    <>
      <PageHead title="Chekdan xarid" back />
      <div className="receipt-card">
        <span className="receipt-ico tone-blue"><Glyph name="ScanLine" size={34} /></span>
        <strong className="receipt-title">Chekni botga yuboring</strong>
        <p className="receipt-text">
          Xarid chekining rasmini yoki faylini Telegram bot chatiga yuboring. Bot chekni o‘qiydi va buyurtmani xaridlarga qo‘shadi.
        </p>
      </div>
      <ol className="receipt-steps">
        <li><span>1</span>Ilovani yoping va bot chatiga qayting.</li>
        <li><span>2</span>Chek rasmini chatga yuboring.</li>
        <li><span>3</span>Bot savollariga javob bering va xaridni tasdiqlang.</li>
      </ol>
      <button type="button" className="btn-primary-block" onClick={close}>Botga qaytish</button>
      <button type="button" className="btn-soft" onClick={() => navigate("/tovarlar/orders")}>Xaridlarni ko‘rish</button>
    </>
  );
}
