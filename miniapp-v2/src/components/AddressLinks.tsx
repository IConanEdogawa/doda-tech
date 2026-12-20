type AddressLinksProps = {
  address?: string;
  matchedAddress?: string;
  matchedLabel?: string;
  naver?: string;
  kakao?: string;
};

export function AddressLinks({ address, matchedAddress, matchedLabel, naver, kakao }: AddressLinksProps) {
  const shown = (matchedAddress || address || "").trim();
  if (!shown) return null;
  return (
    <div className="address-block">
      <span className="row-sub">Manzil: {shown}</span>
      {matchedAddress && address && matchedAddress !== address ? (
        <span className="row-sub">Chekdagi manzil: {address}{matchedLabel ? ` · ${matchedLabel}` : ""}</span>
      ) : null}
      <div className="address-maps">
        {naver ? (
          <a className="map-link" href={naver} target="_blank" rel="noreferrer">
            Naver xarita
          </a>
        ) : null}
        {kakao ? (
          <a className="map-link" href={kakao} target="_blank" rel="noreferrer">
            Kakao xarita
          </a>
        ) : null}
      </div>
    </div>
  );
}
