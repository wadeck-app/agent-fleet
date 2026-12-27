# timing

Time and ordering: clocks, schedulers (system and fake) and the serial queue.

- `Clock.ts`: Source of time for components that wait (idle timers, ages).
- `FakeClock.ts`: A clock that moves only when told to.
- `FakeScheduler.ts`: A scheduler driven by a FakeClock: nothing fires until `advance` moves time past its due moment.
- `Scheduler.ts`: Runs a callback once after a delay.
- `SerialQueue.ts`: Runs async operations one after the other, in call order.
- `SystemClock.ts`: The wall clock.
- `SystemScheduler.ts`: The real timers.
