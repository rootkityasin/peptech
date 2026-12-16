"use client"

import React, { useState } from "react"

export interface CustomerAvatarProps {
  src?: string | null
  firstName?: string | null
  lastName?: string | null
  email?: string | null
  alt?: string
  initialsClassName?: string
}

function resolveInitials(
  firstName?: string | null,
  lastName?: string | null,
  email?: string | null
): string {
  const letters = ((firstName?.[0] || "") + (lastName?.[0] || "")).trim().toUpperCase()
  if (letters) return letters
  return (email?.[0] || "A").toUpperCase()
}

/**
 * Renders customer avatar images with no-referrer policy (required by Google's
 * image CDN) and automatic fallback to initials if loading fails.
 */
export function CustomerAvatar({
  src,
  firstName,
  lastName,
  email,
  alt = "",
  initialsClassName = "text-xs",
}: CustomerAvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const cleanSrc = typeof src === "string" && src.trim().length > 0 ? src.trim() : null

  if (cleanSrc && failedSrc !== cleanSrc) {
    return (
      <img
        src={cleanSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(cleanSrc)}
        className="w-full h-full object-cover"
      />
    )
  }

  return (
    <div
      className={`w-full h-full bg-[#0b1f3a] text-white font-bold flex items-center justify-center ${initialsClassName}`}
    >
      {resolveInitials(firstName, lastName, email)}
    </div>
  )
}
