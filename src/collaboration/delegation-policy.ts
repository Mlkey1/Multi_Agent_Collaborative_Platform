import type { RoleDefinition } from "../domain/contracts.js";

export class DelegationPolicy {
  private readonly roles: Map<string, RoleDefinition>;

  public constructor(roles: RoleDefinition[]) {
    this.roles = new Map(roles.map((role) => [role.agent_id, role]));
  }

  public chooseOwner(requiredCapabilities: string[], excludeAgentId?: string): RoleDefinition {
    const candidate = [...this.roles.values()].find((role) => role.agent_id !== excludeAgentId && requiredCapabilities.every((capability) => role.capabilities.includes(capability)));
    if (!candidate) throw new Error(`no role can satisfy capabilities: ${requiredCapabilities.join(", ")}`);
    return candidate;
  }

  public assertCanDelegate(requesterId: string): void {
    const requester = this.roles.get(requesterId);
    if (!requester) throw new Error(`unknown delegator: ${requesterId}`);
    if (!requester.capabilities.includes("delegation") && requester.role.toLowerCase() !== "coordinator") {
      throw new Error(`role cannot delegate: ${requesterId}`);
    }
  }

  public assertCanHandle(ownerId: string, requiredCapabilities: string[]): void {
    const owner = this.roles.get(ownerId);
    if (!owner) throw new Error(`unknown task owner: ${ownerId}`);
    if (!requiredCapabilities.every((capability) => owner.capabilities.includes(capability))) {
      throw new Error(`role lacks required capabilities: ${ownerId}`);
    }
  }
}
