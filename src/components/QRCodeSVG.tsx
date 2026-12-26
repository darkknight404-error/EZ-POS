import React, { useMemo } from 'react';
import { generateQRMatrix } from '../utils/qrCode';

interface QRCodeSVGProps {
  value: string;
  size?: number;
  className?: string;
}

export const QRCodeSVG: React.FC<QRCodeSVGProps> = ({ value, size = 128, className = '' }) => {
  const matrix = useMemo(() => generateQRMatrix(value || 'https://ezpos.app'), [value]);
  const n = matrix.length;
  const quiet = 4;
  const total = n + quiet * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      className={`bg-white ${className}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="QR Code"
    >
      <rect width={total} height={total} fill="#ffffff" />
      {matrix.map((row, r) =>
        row.map((on, c) =>
          on ? <rect key={`${r}-${c}`} x={c + quiet} y={r + quiet} width={1} height={1} fill="#000000" /> : null
        )
      )}
    </svg>
  );
};
