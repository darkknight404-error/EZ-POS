import React from 'react';

interface PercetakanLogoMarkProps {
  className?: string;
}

/**
 * Dedicated print-shop (Percetakan / Digital Printing) emblem SVG:
 * wide-format printer/plotter feeding a sheet with CMYK registration accent dots.
 */
export const PercetakanLogoMark: React.FC<PercetakanLogoMarkProps> = ({
  className = 'w-6 h-6',
}) => {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Logo Percetakan"
    >
      {/* Top paper roll / media feeder */}
      <rect x="9" y="4" width="18" height="7" rx="2" fill="#dbeafe" stroke="#1d5bd6" strokeWidth="2" />
      <line x1="12" y1="7.5" x2="24" y2="7.5" stroke="#1d5bd6" strokeWidth="1.6" strokeLinecap="round" />

      {/* Plotter / printer body */}
      <rect x="4" y="10" width="28" height="12" rx="3.5" fill="#1d5bd6" />
      <rect x="7" y="13" width="12" height="2.4" rx="1.2" fill="#93c5fd" />

      {/* CMYK registration dots */}
      <circle cx="23.5" cy="14.2" r="1.5" fill="#22d3ee" />
      <circle cx="27" cy="14.2" r="1.5" fill="#f43f5e" />
      <circle cx="25.25" cy="17.2" r="1.5" fill="#facc15" />

      {/* Printed banner sheet emerging */}
      <path
        d="M9.5 19.5H26.5V29.5C26.5 30.8807 25.3807 32 24 32H12C10.6193 32 9.5 30.8807 9.5 29.5V19.5Z"
        fill="#ffffff"
        stroke="#1d5bd6"
        strokeWidth="2"
      />
      <line x1="13" y1="24" x2="23" y2="24" stroke="#1d5bd6" strokeWidth="2" strokeLinecap="round" />
      <line x1="13" y1="27.5" x2="19.5" y2="27.5" stroke="#60a5fa" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
};
