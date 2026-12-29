const fixture = JSON.parse(String.raw`{
  "objects": [
    {
      "case": "control",
      "cluster": "b",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "0a2025ca-f503-425e-a1c9-d912123df0fa",
        "pod_uid": "9942b30e-aa43-475f-a36b-1c17a69c31b4",
        "container": "app",
        "from_ns": "1798446997596690775",
        "at_ns": "1798446997935758568",
        "until_ns": "1798446998123772102"
      }
    },
    {
      "case": "pulse",
      "cluster": "a",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "18d0e156-356b-4f86-9f00-12ac12898d45",
        "pod_uid": "de3de374-4870-4199-875d-4691a3563832",
        "container": "app",
        "from_ns": "1798446998123798280",
        "at_ns": "1798447002588446342",
        "until_ns": "1798447002775014146"
      }
    },
    {
      "case": "control-after",
      "cluster": "b",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "0a2025ca-f503-425e-a1c9-d912123df0fa",
        "pod_uid": "9942b30e-aa43-475f-a36b-1c17a69c31b4",
        "container": "app",
        "from_ns": "1798447002775037655",
        "at_ns": "1798447003104235208",
        "until_ns": "1798447003299650677"
      }
    },
    {
      "case": "rebuilt",
      "cluster": "a",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "1350a314-9786-4fc8-b201-d4e7a58ce10c",
        "pod_uid": "6c8cd149-1050-4652-acf8-4465c3454e8e",
        "container": "app",
        "from_ns": "1798447004600327640",
        "at_ns": "1798447004929959318",
        "until_ns": "1798447005109004338"
      }
    },
    {
      "case": "rescheduled",
      "cluster": "a",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "07038b60-4fbf-4082-9d49-5f6ea34eabb1",
        "pod_uid": "cd0e0e65-e453-4b81-a3bb-2173ca18b71b",
        "container": "app",
        "from_ns": "1798447007519751262",
        "at_ns": "1798447007827681453",
        "until_ns": "1798447008014982486"
      }
    },
    {
      "case": "short",
      "cluster": "b",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "b3401d27-8008-421a-8852-b08e7248eace",
        "pod_uid": "6582d4b7-ea7d-43df-a94c-49da379de8ec",
        "container": "app",
        "from_ns": "1798447009898672876",
        "at_ns": "1798447010204970251",
        "until_ns": "1798447010398867066"
      }
    },
    {
      "case": "new-root",
      "cluster": "b",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "fc0c6a7d-ee13-4764-8627-3909be0c0ce4",
        "replica_set_uid": "2ef4a8eb-bac5-4d6e-a9af-65d62552074d",
        "pod_uid": "5f824197-b328-4868-a57c-81dc9561a2fc",
        "container": "app",
        "from_ns": "1798447027255299433",
        "at_ns": "1798447027584683180",
        "until_ns": "1798447027774661206"
      }
    },
    {
      "case": "still-authorized",
      "cluster": "b",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "fc0c6a7d-ee13-4764-8627-3909be0c0ce4",
        "replica_set_uid": "2ef4a8eb-bac5-4d6e-a9af-65d62552074d",
        "pod_uid": "5f824197-b328-4868-a57c-81dc9561a2fc",
        "container": "app",
        "from_ns": "1798447027943466572",
        "at_ns": "1798447028260776062",
        "until_ns": "1798447028445957987"
      }
    },
    {
      "case": "re-enabled",
      "cluster": "a",
      "pod": "panel-0",
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "07038b60-4fbf-4082-9d49-5f6ea34eabb1",
        "pod_uid": "cd0e0e65-e453-4b81-a3bb-2173ca18b71b",
        "container": "app",
        "from_ns": "1798447028446291452",
        "at_ns": "1798447028765657054",
        "until_ns": "1798447028952612267"
      }
    }
  ],
  "replies": [
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "07038b60-4fbf-4082-9d49-5f6ea34eabb1",
        "pod_uid": "cd0e0e65-e453-4b81-a3bb-2173ca18b71b",
        "container": "app",
        "from_ns": "1798447028446291452",
        "at_ns": "1798447028765657054",
        "until_ns": "1798447028952612267"
      },
      "evidence": "E09",
      "host": "84d55f5d-bc47-424e-99e3-4bf0160c4eff",
      "instance": "ce767c7575f4f7f8fd1820c0576805e2509280be93aeedf9ee073a4b19c5b017",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "fc0c6a7d-ee13-4764-8627-3909be0c0ce4",
        "replica_set_uid": "2ef4a8eb-bac5-4d6e-a9af-65d62552074d",
        "pod_uid": "5f824197-b328-4868-a57c-81dc9561a2fc",
        "container": "app",
        "from_ns": "1798447027943466572",
        "at_ns": "1798447028260776062",
        "until_ns": "1798447028445957987"
      },
      "evidence": "E08",
      "host": "dce3c720-9e75-420b-9553-8aaaff244f12",
      "instance": "05540a19230a1ded15627f279f2215c8f4822ad4b10818b93323d3ad7f83812d",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "fc0c6a7d-ee13-4764-8627-3909be0c0ce4",
        "replica_set_uid": "2ef4a8eb-bac5-4d6e-a9af-65d62552074d",
        "pod_uid": "5f824197-b328-4868-a57c-81dc9561a2fc",
        "container": "app",
        "from_ns": "1798447027255299433",
        "at_ns": "1798447027584683180",
        "until_ns": "1798447027774661206"
      },
      "evidence": "E07",
      "host": "dce3c720-9e75-420b-9553-8aaaff244f12",
      "instance": "05540a19230a1ded15627f279f2215c8f4822ad4b10818b93323d3ad7f83812d",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "b3401d27-8008-421a-8852-b08e7248eace",
        "pod_uid": "6582d4b7-ea7d-43df-a94c-49da379de8ec",
        "container": "app",
        "from_ns": "1798447009898672876",
        "at_ns": "1798447010204970251",
        "until_ns": "1798447010398867066"
      },
      "evidence": "E06",
      "host": "dce3c720-9e75-420b-9553-8aaaff244f12",
      "instance": "88c62f483bb5fa1ca022e3992044b60dd8521a1a806cdf513a822030c0914418",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "07038b60-4fbf-4082-9d49-5f6ea34eabb1",
        "pod_uid": "cd0e0e65-e453-4b81-a3bb-2173ca18b71b",
        "container": "app",
        "from_ns": "1798447007519751262",
        "at_ns": "1798447007827681453",
        "until_ns": "1798447008014982486"
      },
      "evidence": "E05",
      "host": "84d55f5d-bc47-424e-99e3-4bf0160c4eff",
      "instance": "ce767c7575f4f7f8fd1820c0576805e2509280be93aeedf9ee073a4b19c5b017",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "1350a314-9786-4fc8-b201-d4e7a58ce10c",
        "pod_uid": "6c8cd149-1050-4652-acf8-4465c3454e8e",
        "container": "app",
        "from_ns": "1798447004600327640",
        "at_ns": "1798447004929959318",
        "until_ns": "1798447005109004338"
      },
      "evidence": "E04",
      "host": "9bc60c66-1344-4bf9-9caa-a1c2365bcde7",
      "instance": "881914d2fba832b7bcd1bb1822c151d579bd5ea4eea1c0d2a333604a80ac30ee",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "0a2025ca-f503-425e-a1c9-d912123df0fa",
        "pod_uid": "9942b30e-aa43-475f-a36b-1c17a69c31b4",
        "container": "app",
        "from_ns": "1798447002775037655",
        "at_ns": "1798447003104235208",
        "until_ns": "1798447003299650677"
      },
      "evidence": "E03",
      "host": "dce3c720-9e75-420b-9553-8aaaff244f12",
      "instance": "4373572f2951c7e7e9b01b4fa397ea3b07eb9339df49a89b8b449d6fc83ae564",
      "delta": 0
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lnd1rqio0",
        "anchor": "08f01de4-be63-4843-9986-8817068afb8d",
        "revision": "fixture-a",
        "namespace": "phase-b",
        "root_uid": "a1c6d2ee-ed00-4d73-bfcc-d59f49592060",
        "replica_set_uid": "18d0e156-356b-4f86-9f00-12ac12898d45",
        "pod_uid": "de3de374-4870-4199-875d-4691a3563832",
        "container": "app",
        "from_ns": "1798446998123798280",
        "at_ns": "1798447002588446342",
        "until_ns": "1798447002775014146"
      },
      "evidence": "E02",
      "host": "9bc60c66-1344-4bf9-9caa-a1c2365bcde7",
      "instance": "67e705e999c9733093c721ea74413aba59f9525ed04265c4af116fb318490345",
      "delta": 41
    },
    {
      "selection": {
        "source": "c211e4a9-6423-479f-bfa1-70d8bdbf421d",
        "registration": "a54lndbhcb28",
        "anchor": "893acb1e-f630-42ab-a19e-9875acc6719a",
        "revision": "fixture-b",
        "namespace": "phase-b",
        "root_uid": "40a34ba2-d33e-4d0e-9fbf-6851376836cf",
        "replica_set_uid": "0a2025ca-f503-425e-a1c9-d912123df0fa",
        "pod_uid": "9942b30e-aa43-475f-a36b-1c17a69c31b4",
        "container": "app",
        "from_ns": "1798446997596690775",
        "at_ns": "1798446997935758568",
        "until_ns": "1798446998123772102"
      },
      "evidence": "E01",
      "host": "dce3c720-9e75-420b-9553-8aaaff244f12",
      "instance": "4373572f2951c7e7e9b01b4fa397ea3b07eb9339df49a89b8b449d6fc83ae564",
      "delta": 0
    }
  ],
  "denied": [
    "unbound",
    "ambiguous",
    "expired",
    "rebuilt",
    "revoked",
    "moved",
    "stopped",
    "replay",
    "unavailable",
    "unknown",
    "short-id",
    "history",
    "wrong-site"
  ]
}`);
