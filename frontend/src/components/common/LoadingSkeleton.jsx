import React from 'react'

export const SkeletonCard = () => (
  <div className="card animate-pulse">
    <div className="h-4 bg-primary-gray rounded w-1/3 mb-4"></div>
    <div className="h-8 bg-primary-gray rounded w-2/3 mb-2"></div>
    <div className="h-4 bg-primary-gray rounded w-1/2"></div>
  </div>
)

export const SkeletonTable = ({ rows = 5 }) => (
  <div className="w-full">
    <div className="flex gap-4 mb-4">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="h-4 bg-primary-gray rounded flex-1"></div>
      ))}
    </div>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="flex gap-4 mb-3">
        {[1, 2, 3, 4, 5].map((j) => (
          <div key={j} className="h-10 bg-primary-gray rounded flex-1"></div>
        ))}
      </div>
    ))}
  </div>
)

export const SkeletonProduct = () => (
  <div className="card animate-pulse">
    <div className="h-48 bg-primary-gray rounded-lg mb-4"></div>
    <div className="h-5 bg-primary-gray rounded w-3/4 mb-2"></div>
    <div className="h-4 bg-primary-gray rounded w-1/2 mb-4"></div>
    <div className="flex justify-between">
      <div className="h-6 bg-primary-gray rounded w-1/4"></div>
      <div className="h-8 bg-primary-gray rounded w-1/4"></div>
    </div>
  </div>
)
