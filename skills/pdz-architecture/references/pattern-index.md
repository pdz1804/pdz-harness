# Pattern index

A lookup by the problem you have, not by the name you like. Each row: the problem, the pattern, one line in our own words, a link to the source. Read the source before relying on a row; the line here is a pointer, not the pattern. "No pattern" is a candidate for every problem.

Rule for edits: add a row only with an https link, and write the line yourself. Do not paste text, diagrams or code from a source. Sources are limited to those below the table.

| Problem | Pattern | In our words | Source |
|---|---|---|---|
| One part must reach a thing with an awkward interface | Adapter | Wrap it so the rest of the code sees the shape it expects | https://refactoring.guru/design-patterns/adapter |
| A subsystem is hard to use whole | Facade | Offer one small front door and keep the inside private | https://refactoring.guru/design-patterns/facade |
| Behaviour must vary by choice at run time | Strategy | Put each variant behind one interface and pick one when needed | https://refactoring.guru/design-patterns/strategy |
| Behaviour changes with the state an object is in | State | Give each state its own handler instead of one big conditional | https://refactoring.guru/design-patterns/state |
| Many parts must react when one thing changes | Observer | The changing part keeps a list of listeners and tells them | https://refactoring.guru/design-patterns/observer |
| A request should be queued, logged or undone | Command | Turn the request into a value that can be stored and replayed | https://refactoring.guru/design-patterns/command |
| Extra behaviour is wanted without a subclass per mix | Decorator | Wrap an object in another with the same interface that adds a step | https://refactoring.guru/design-patterns/decorator |
| The kind of object to create varies | Factory Method | Let one place decide which concrete type to make | https://refactoring.guru/design-patterns/factory-method |
| An object takes many steps or options to build | Builder | Assemble it step by step and hand back the finished object | https://refactoring.guru/design-patterns/builder |
| Business rules tangle with storage and screens | Hexagonal (ports and adapters) | The core talks to ports; adapters connect users, tests and stores | https://alistair.cockburn.us/hexagonal-architecture/ |
| Source code depends the wrong way round | Clean Architecture dependency rule | Dependencies point toward the core rules, never out to details | https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html |
| A large domain has clashing meanings for one word | DDD bounded contexts | Draw a boundary inside which each term has one meaning | https://martinfowler.com/bliki/DomainDrivenDesign.html |
| Reads and writes need different shapes or scale | CQRS | Keep a write model and a read model; accept the lag between them | https://learn.microsoft.com/en-us/azure/architecture/patterns/cqrs |
| Domain logic placement is unclear | Transaction Script, Domain Model, Service Layer | Pick how much logic lives in procedures versus objects, by domain size | https://martinfowler.com/eaaCatalog/ |
| Systems must exchange messages reliably | Messaging channels and routing | Choose channels, routers and translators by how messages flow | https://www.enterpriseintegrationpatterns.com/patterns/messaging/ |
| A multi-step change spans several services | Saga | Run local steps in turn and undo with compensating steps on failure | https://microservices.io/patterns/index.html |
| A remote call fails for a short time | Retry | Try again a few times with a delay and a cap | https://learn.microsoft.com/en-us/azure/architecture/patterns/retry |
| A remote dependency stays down and callers pile up | Circuit Breaker | Stop calling for a while after repeated failures, then probe | https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker |
| One failing part drags the others down | Bulkhead | Give each consumer its own pool so a failure stays inside it | https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead |
| A message may be delivered twice | Idempotent consumer | Make handling the same message again change nothing | https://microservices.io/patterns/index.html |
| Old system must be replaced without a stop | Strangler fig | Route slices to the new system one at a time, old and new side by side | https://martinfowler.com/bliki/StranglerFigApplication.html |
| A widely used part must be swapped in small steps | Branch by abstraction | Put an interface in front, move callers, switch, then delete the old | https://martinfowler.com/bliki/BranchByAbstraction.html |
| A new model must not leak old terms into it | Anti-corruption layer | A translating boundary between the old and the new model | https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer |
| Unsure the whole design is needed yet | Monolith first | Start as one deployable and split when a boundary has proven itself | https://martinfowler.com/bliki/MonolithFirst.html |
| A feature is built for a need that may never come | YAGNI | Do not build it now; the cost of carrying it is real | https://martinfowler.com/bliki/Yagni.html |
| A model must do a task with several steps | Prompt chaining, routing, orchestrator-workers | Prefer fixed code paths; let the model steer only when that measurably helps | https://www.anthropic.com/engineering/building-effective-agents |
| Unsure how much agent structure is enough | Complexity ladder | Use a direct call, then one agent with tools, then several; stop at the lowest that works | https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/ai-agent-design-patterns |

## Known anti-patterns to flag

| Smell in the design | Name | Source |
|---|---|---|
| A call per row where one call would do | Chatty I/O | https://learn.microsoft.com/en-us/azure/architecture/antipatterns/ |
| Failed calls retried until the service falls over | Retry storm | https://learn.microsoft.com/en-us/azure/architecture/antipatterns/ |
| All data in one store that suits only part of it | Monolithic persistence | https://learn.microsoft.com/en-us/azure/architecture/antipatterns/ |
| Too simple a structure for the domain, or too heavy for it | Big ball of mud, or overhead | https://learn.microsoft.com/en-us/azure/architecture/guide/architecture-styles/ |

## Sources and licences

Sources used: refactoring.guru, Fowler's catalog and bliki, Enterprise Integration Patterns, microservices.io, the Azure Architecture Center, Cockburn, Martin, and Anthropic's agent post. Licences differ and some are unclear, which is why rows carry our own words and a link only. Details and the licence notes are in `plans/v0.3.0/research.md`, section A3. Not used: patterns.dev and AWS pages.
