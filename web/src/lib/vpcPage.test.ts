import { describe, expect, it } from "vitest";
import type { PageSubnet, VpcPage } from "../api/vpc";
import {
  daysOf,
  gbWords,
  mappedExits,
  mappedSubnets,
  publicSubnets,
  residentRoute,
  residentsShown,
  vpcLabelFor,
  vpcPage,
  vpcPageForAction,
  vpcPlaceOfCall,
  vpcPlaceOfCommand,
  vpcTabOf,
  vpcVerdictLinks,
} from "./vpcPage";

function subnet(label: string, state: PageSubnet["state"], isPublic = false): PageSubnet {
  return {
    id: `subnet-${label}`,
    label,
    zone: "us-east-1a",
    cidr: "10.0.0.0/24",
    free_ips: 200,
    size: 251,
    route_table: "rtb-1",
    state,
    tone: "",
    way: "",
    exit: state === "out" ? "nat-1" : "igw-1",
    says: "",
    fix: "",
    is_public: isPublic,
    residents: [],
    endpoints: [],
    pays_nat_for: [],
  };
}

function page(subnets: PageSubnet[]): VpcPage {
  return {
    vpc: {
      id: "vpc-1",
      name: "acme-prod",
      label: "acme-prod",
      cidr: "10.0.0.0/16",
      region: "us-east-1",
      is_default: false,
    },
    days: 30,
    map: {
      zones: [{ zone: "us-east-1a", subnets }],
      exits: [
        { id: "missing-s3", kind: "missing", label: "", detail: "", tone: "warn", zone: "", gb: null, problem: "" },
        { id: "igw-1", kind: "igw", label: "", detail: "", tone: "", zone: "", gb: null, problem: "" },
        { id: "nat-1", kind: "nat", label: "", detail: "", tone: "", zone: "us-east-1a", gb: 3, problem: "" },
      ],
    },
  } as unknown as VpcPage;
}

describe("a VPC's page", () => {
  it("names its tabs and days in the address", () => {
    expect(vpcPage("acme-prod")).toBe("#/vpc/@vpc/acme-prod");
    expect(vpcPage("acme-prod", "subnets", 7)).toBe("#/vpc/@vpc/acme-prod?tab=subnets&days=7");
    expect(vpcTabOf({ tab: "groups" }).label).toBe("Security groups");
    expect(vpcTabOf({ tab: "nope" }).key).toBe("overview");
    expect(daysOf({ days: "7" })).toBe(7);
    expect(daysOf({ days: "900" })).toBe(30);
  });

  it("sends a finding's call to its tab, and leaves commands and other VPCs alone", () => {
    const names = ["acme-prod", "vpc-1"];
    expect(vpcPageForAction(names, { call: "subnets('acme-prod')", command: "subnets", args: ["acme-prod"] })).toBe(
      "#/vpc/@vpc/acme-prod?tab=subnets",
    );
    expect(
      vpcPageForAction(names, { call: "security_groups('vpc-1')", command: "security_groups", args: ["vpc-1"] }),
    ).toBe("#/vpc/@vpc/acme-prod?tab=groups");
    expect(vpcPageForAction(names, { call: "subnets('other')", command: "subnets", args: ["other"] })).toBeNull();
    expect(vpcPageForAction(names, { call: "aws ec2 ...", cli: true })).toBeNull();
    expect(vpcLabelFor({ call: "inside()", command: "inside" })).toBe("Open Inside");
  });

  it("opens VPC's commands on the VPC they name, else on the list", () => {
    expect(vpcPlaceOfCommand("security_groups", { vpc: "acme-prod", run: "1" })).toBe(
      "#/vpc/@vpc/acme-prod?tab=groups",
    );
    expect(vpcPlaceOfCommand("vpc_info", { vpc: "acme-prod", days: "7" })).toBe("#/vpc/@vpc/acme-prod?days=7");
    expect(vpcPlaceOfCommand("subnets", {})).toBe("#/vpc/vpcs");
    expect(vpcPlaceOfCall({ call: "vpcs()", command: "vpcs" })).toBe("#/vpc/vpcs");
    expect(vpcPlaceOfCall({ call: "routes('dev')", command: "routes", args: ["dev"] })).toBe(
      "#/vpc/@vpc/dev?tab=routes",
    );
    expect(vpcPlaceOfCall({ call: "aws ec2 ...", cli: true })).toBeNull();
  });

  it("opens what runs inside on its own page", () => {
    expect(residentRoute("lambda", "orders-etl")).toBe("#/lambda_functions/@function/orders-etl");
    expect(residentRoute("opensearch", "search")).toBe("#/opensearch/@store/search");
    expect(residentRoute("instance", "i-1")).toBeNull();
  });

  it("maps private subnets, says public ones apart and stacks the ways out", () => {
    const drawn = page([subnet("public-a", "public", true), subnet("private-a", "out"), subnet("private-c", "broken")]);
    expect(mappedSubnets(drawn).map((each) => each.label)).toEqual(["private-a", "private-c"]);
    expect(publicSubnets(drawn).map((each) => each.label)).toEqual(["public-a"]);
    expect(mappedExits(drawn).map((exit) => exit.kind)).toEqual(["nat", "igw", "missing"]);
    expect(vpcVerdictLinks(drawn)[0]).toEqual({ label: "See the fix", href: "#aa-vpc-fixes", isPrimary: true });
    expect(vpcVerdictLinks(page([subnet("private-a", "out")]))[0]?.label).toBe("Subnets");
  });

  it("puts the stranded residents first and counts the rest", () => {
    const residents = [
      { kind: "opensearch", kind_words: "", name: "search", interfaces: 1, stranded: false },
      { kind: "lambda", kind_words: "", name: "orders-etl", interfaces: 1, stranded: true },
    ];
    const { shown, more } = residentsShown(residents, 1);
    expect(shown.map((each) => each.name)).toEqual(["orders-etl"]);
    expect(more).toBe(1);
    expect(gbWords(106.1)).toBe("106 GB");
    expect(gbWords(0.42)).toBe("0.4 GB");
    expect(gbWords(null)).toBe("—");
  });
});
