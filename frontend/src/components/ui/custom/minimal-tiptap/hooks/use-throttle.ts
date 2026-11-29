import {useRef, useCallback} from 'react'

export function useThrottle<T extends (...args: never[]) => void>(
    callback: T,
    delay: number
): (...args: Parameters<T>) => void {
    const lastRan = useRef(0)
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    return useCallback(
        (...args: Parameters<T>) => {
            const handler = () => {
                if (Date.now() - lastRan.current >= delay) {
                    callback(...args)
                    lastRan.current = Date.now()
                } else {
                    if (timeoutRef.current) {
                        clearTimeout(timeoutRef.current)
                    }
                    timeoutRef.current = setTimeout(
                        () => {
                            callback(...args)
                            lastRan.current = Date.now()
                        },
                        delay - (Date.now() - lastRan.current)
                    )
                }
            }

            handler()
        },
        [callback, delay]
    )
}
