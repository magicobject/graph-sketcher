/** Thrown by a contract whose work package has not been delivered. `never` lets a stub satisfy its return type. */
export function notBuiltYet(workPackage: string): never {
  throw new Error(`Not built yet: this is work package ${workPackage} (docs/work-packages.md).`);
}
