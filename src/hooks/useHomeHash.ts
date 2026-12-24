import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const ANCHORS = ['#about', '#activities', '#projects', '#recruit', '#members']

/** Links such as /#recruit scroll to that part of the one-screen home. */
export function useHomeHash() {
  const { hash } = useLocation()
  useEffect(() => {
    if (ANCHORS.includes(hash)) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
}
