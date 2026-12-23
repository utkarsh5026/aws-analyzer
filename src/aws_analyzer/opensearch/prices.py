"""
OpenSearch's price tables: each instance type's hourly price, vCPUs and memory, storage and Serverless
prices, and the Bedrock embedding models search() can call. us-east-1 list prices; pass
OpenSearchAnalyzer(prices={...}) for your own.
"""

from __future__ import annotations


# Instance type -> (USD per hour, vCPUs, memory in GiB). us-east-1 on-demand list prices for OpenSearch Service, read
# from the AWS Price List API (the AmazonES offer file) on 2026-10-05. Data nodes, dedicated master nodes and
# UltraWarm nodes are all billed per instance-hour at these prices. Other regions differ; pass
# OpenSearchAnalyzer(prices={"r6g.large.search": 0.20}) to use your own.
INSTANCE_TYPES: dict[str, tuple[float, int, float]] = {
    # t: small, burstable (development and testing)
    "t2.micro.search": (0.018, 1, 1),
    "t2.small.search": (0.036, 1, 2),
    "t2.medium.search": (0.073, 2, 4),
    "t3.small.search": (0.036, 2, 2),
    "t3.medium.search": (0.073, 2, 4),
    # m: general purpose
    "m5.large.search": (0.142, 2, 8),
    "m5.xlarge.search": (0.283, 4, 16),
    "m5.2xlarge.search": (0.566, 8, 32),
    "m5.4xlarge.search": (1.133, 16, 64),
    "m5.12xlarge.search": (3.398, 48, 192),
    "m6g.large.search": (0.128, 2, 8),
    "m6g.xlarge.search": (0.256, 4, 16),
    "m6g.2xlarge.search": (0.511, 8, 32),
    "m6g.4xlarge.search": (1.023, 16, 64),
    "m6g.8xlarge.search": (2.045, 32, 128),
    "m6g.12xlarge.search": (3.068, 48, 192),
    "m7g.medium.search": (0.068, 1, 4),
    "m7g.large.search": (0.135, 2, 8),
    "m7g.xlarge.search": (0.271, 4, 16),
    "m7g.2xlarge.search": (0.542, 8, 32),
    "m7g.4xlarge.search": (1.084, 16, 64),
    "m7g.8xlarge.search": (2.167, 32, 128),
    "m7g.12xlarge.search": (3.251, 48, 192),
    "m7g.16xlarge.search": (4.335, 64, 256),
    "m7i.large.search": (0.161, 2, 8),
    "m7i.xlarge.search": (0.323, 4, 16),
    "m7i.2xlarge.search": (0.645, 8, 32),
    "m7i.4xlarge.search": (1.29, 16, 64),
    "m7i.8xlarge.search": (2.58, 32, 128),
    "m7i.12xlarge.search": (3.871, 48, 192),
    "m7i.16xlarge.search": (5.161, 64, 256),
    "m8g.medium.search": (0.075, 1, 4),
    "m8g.large.search": (0.15, 2, 8),
    "m8g.xlarge.search": (0.299, 4, 16),
    "m8g.2xlarge.search": (0.597, 8, 32),
    "m8g.4xlarge.search": (1.193, 16, 64),
    "m8g.8xlarge.search": (2.385, 32, 128),
    "m8g.12xlarge.search": (3.577, 48, 192),
    "m8g.16xlarge.search": (4.769, 64, 256),
    # c: compute optimized
    "c5.large.search": (0.125, 2, 4),
    "c5.xlarge.search": (0.251, 4, 8),
    "c5.2xlarge.search": (0.502, 8, 16),
    "c5.4xlarge.search": (1.003, 16, 32),
    "c5.9xlarge.search": (2.257, 36, 72),
    "c5.18xlarge.search": (4.514, 72, 144),
    "c6g.large.search": (0.113, 2, 4),
    "c6g.xlarge.search": (0.226, 4, 8),
    "c6g.2xlarge.search": (0.452, 8, 16),
    "c6g.4xlarge.search": (0.903, 16, 32),
    "c6g.8xlarge.search": (1.806, 32, 64),
    "c6g.12xlarge.search": (2.709, 48, 96),
    "c7g.large.search": (0.12, 2, 4),
    "c7g.xlarge.search": (0.241, 4, 8),
    "c7g.2xlarge.search": (0.481, 8, 16),
    "c7g.4xlarge.search": (0.963, 16, 32),
    "c7g.8xlarge.search": (1.926, 32, 64),
    "c7g.12xlarge.search": (2.888, 48, 96),
    "c7g.16xlarge.search": (3.851, 64, 128),
    "c7i.large.search": (0.143, 2, 4),
    "c7i.xlarge.search": (0.286, 4, 8),
    "c7i.2xlarge.search": (0.571, 8, 16),
    "c7i.4xlarge.search": (1.142, 16, 32),
    "c7i.8xlarge.search": (2.285, 32, 64),
    "c7i.12xlarge.search": (3.427, 48, 96),
    "c7i.16xlarge.search": (4.57, 64, 128),
    "c8g.large.search": (0.133, 2, 4),
    "c8g.xlarge.search": (0.265, 4, 8),
    "c8g.2xlarge.search": (0.53, 8, 16),
    "c8g.4xlarge.search": (1.06, 16, 32),
    "c8g.8xlarge.search": (2.119, 32, 64),
    "c8g.12xlarge.search": (3.178, 48, 96),
    "c8g.16xlarge.search": (4.237, 64, 128),
    # r: memory optimized, the usual choice for vector search (k-NN graphs live in memory)
    "r5.large.search": (0.186, 2, 16),
    "r5.xlarge.search": (0.372, 4, 32),
    "r5.2xlarge.search": (0.743, 8, 64),
    "r5.4xlarge.search": (1.487, 16, 128),
    "r5.12xlarge.search": (4.46, 48, 384),
    "r6g.large.search": (0.167, 2, 16),
    "r6g.xlarge.search": (0.335, 4, 32),
    "r6g.2xlarge.search": (0.669, 8, 64),
    "r6g.4xlarge.search": (1.339, 16, 128),
    "r6g.8xlarge.search": (2.677, 32, 256),
    "r6g.12xlarge.search": (4.016, 48, 384),
    "r6gd.large.search": (0.191, 2, 16),
    "r6gd.xlarge.search": (0.382, 4, 32),
    "r6gd.2xlarge.search": (0.765, 8, 64),
    "r6gd.4xlarge.search": (1.53, 16, 128),
    "r6gd.8xlarge.search": (3.06, 32, 256),
    "r6gd.12xlarge.search": (4.59, 48, 384),
    "r6gd.16xlarge.search": (6.119, 64, 512),
    "r7g.medium.search": (0.089, 1, 8),
    "r7g.large.search": (0.178, 2, 16),
    "r7g.xlarge.search": (0.356, 4, 32),
    "r7g.2xlarge.search": (0.711, 8, 64),
    "r7g.4xlarge.search": (1.422, 16, 128),
    "r7g.8xlarge.search": (2.845, 32, 256),
    "r7g.12xlarge.search": (4.267, 48, 384),
    "r7g.16xlarge.search": (5.689, 64, 512),
    "r7gd.medium.search": (0.113, 1, 8),
    "r7gd.large.search": (0.226, 2, 16),
    "r7gd.xlarge.search": (0.452, 4, 32),
    "r7gd.2xlarge.search": (0.904, 8, 64),
    "r7gd.4xlarge.search": (1.807, 16, 128),
    "r7gd.8xlarge.search": (3.614, 32, 256),
    "r7gd.12xlarge.search": (5.421, 48, 384),
    "r7gd.16xlarge.search": (7.229, 64, 512),
    "r7i.large.search": (0.212, 2, 16),
    "r7i.xlarge.search": (0.423, 4, 32),
    "r7i.2xlarge.search": (0.847, 8, 64),
    "r7i.4xlarge.search": (1.693, 16, 128),
    "r7i.8xlarge.search": (3.387, 32, 256),
    "r7i.12xlarge.search": (5.08, 48, 384),
    "r7i.16xlarge.search": (6.774, 64, 512),
    "r8g.medium.search": (0.098, 1, 8),
    "r8g.large.search": (0.196, 2, 16),
    "r8g.xlarge.search": (0.392, 4, 32),
    "r8g.2xlarge.search": (0.783, 8, 64),
    "r8g.4xlarge.search": (1.565, 16, 128),
    "r8g.8xlarge.search": (3.13, 32, 256),
    "r8g.12xlarge.search": (4.694, 48, 384),
    "r8g.16xlarge.search": (6.259, 64, 512),
    "r8gd.medium.search": (0.122, 1, 8),
    "r8gd.large.search": (0.244, 2, 16),
    "r8gd.xlarge.search": (0.488, 4, 32),
    "r8gd.2xlarge.search": (0.976, 8, 64),
    "r8gd.4xlarge.search": (1.952, 16, 128),
    "r8gd.8xlarge.search": (3.904, 32, 256),
    "r8gd.12xlarge.search": (5.855, 48, 384),
    "r8gd.16xlarge.search": (7.807, 64, 512),
    # i / im: storage optimized (local NVMe)
    "i3.large.search": (0.25, 2, 15.25),
    "i3.xlarge.search": (0.499, 4, 30.5),
    "i3.2xlarge.search": (0.998, 8, 61),
    "i3.4xlarge.search": (1.997, 16, 122),
    "i3.8xlarge.search": (3.994, 32, 244),
    "i3.16xlarge.search": (7.987, 64, 488),
    "i4g.large.search": (0.247, 2, 16),
    "i4g.xlarge.search": (0.494, 4, 32),
    "i4g.2xlarge.search": (0.988, 8, 64),
    "i4g.4xlarge.search": (1.977, 16, 128),
    "i4g.8xlarge.search": (3.954, 32, 256),
    "i4g.16xlarge.search": (7.907, 64, 512),
    "i4i.large.search": (0.275, 2, 16),
    "i4i.xlarge.search": (0.549, 4, 32),
    "i4i.2xlarge.search": (1.098, 8, 64),
    "i4i.4xlarge.search": (2.197, 16, 128),
    "i4i.8xlarge.search": (4.394, 32, 256),
    "i4i.12xlarge.search": (6.589, 48, 384),
    "i4i.16xlarge.search": (8.786, 64, 512),
    "i4i.24xlarge.search": (13.179, 96, 768),
    "i4i.32xlarge.search": (17.572, 128, 1024),
    "im4gn.large.search": (0.273, 2, 8),
    "im4gn.xlarge.search": (0.546, 4, 16),
    "im4gn.2xlarge.search": (1.091, 8, 32),
    "im4gn.4xlarge.search": (2.183, 16, 64),
    "im4gn.8xlarge.search": (4.366, 32, 128),
    "im4gn.16xlarge.search": (8.731, 64, 256),
    # or / om / oi: OpenSearch optimized (indexes kept in S3)
    "or1.medium.search": (0.105, 1, 8),
    "or1.large.search": (0.209, 2, 16),
    "or1.xlarge.search": (0.419, 4, 32),
    "or1.2xlarge.search": (0.836, 8, 64),
    "or1.4xlarge.search": (1.674, 16, 128),
    "or1.8xlarge.search": (3.346, 32, 256),
    "or1.12xlarge.search": (5.02, 48, 384),
    "or1.16xlarge.search": (6.683, 64, 512),
    "or2.medium.search": (0.1, 1, 8),
    "or2.large.search": (0.2, 2, 16),
    "or2.xlarge.search": (0.401, 4, 32),
    "or2.2xlarge.search": (0.8, 8, 64),
    "or2.4xlarge.search": (1.6, 16, 128),
    "or2.8xlarge.search": (3.2, 32, 256),
    "or2.12xlarge.search": (4.8, 48, 384),
    "or2.16xlarge.search": (6.4, 64, 512),
    "om2.large.search": (0.153, 2, 8),
    "om2.xlarge.search": (0.305, 4, 16),
    "om2.2xlarge.search": (0.61, 8, 32),
    "om2.4xlarge.search": (1.221, 16, 64),
    "om2.8xlarge.search": (2.441, 32, 128),
    "om2.12xlarge.search": (3.662, 48, 192),
    "om2.16xlarge.search": (4.883, 64, 256),
    "oi2.large.search": (0.29172, 2, 16),
    "oi2.xlarge.search": (0.58344, 4, 32),
    "oi2.2xlarge.search": (1.16688, 8, 64),
    "oi2.4xlarge.search": (2.33376, 16, 128),
    "oi2.8xlarge.search": (4.66752, 32, 256),
    "oi2.12xlarge.search": (7.00128, 48, 384),
    "oi2.16xlarge.search": (9.33504, 64, 512),
    "oi2.24xlarge.search": (14.0026, 96, 768),
    # UltraWarm
    "ultrawarm1.medium.search": (0.238, 2, 15.25),
    "ultrawarm1.large.search": (2.68, 16, 122),
}

# USD, us-east-1 list prices for OpenSearch Service storage and OpenSearch Serverless, from the same offer file.
OPENSEARCH_PRICES: dict[str, float] = {
    "gp3": 0.122,  # per GB-month of gp3 EBS storage on each data node (IOPS and throughput above its baseline extra)
    "gp2": 0.135,  # per GB-month of gp2 EBS storage
    "io1": 0.169,  # per GB-month of provisioned-IOPS (io1) storage; the IOPS are billed on top
    "standard": 0.067,  # per GB-month of magnetic storage
    "ocu_hour": 0.24,  # Serverless: per OpenSearch Compute Unit hour, indexing and search alike
    "serverless_storage": 0.024,  # Serverless: per GB-month of index data (kept in S3)
    **{name: spec[0] for name, spec in INSTANCE_TYPES.items()},
}

# OCUs a Serverless collection bills even when idle, with standby replicas (redundancy across Availability Zones) on
# and off: half an OCU each for indexing and search, doubled by the standby copies. Collections that share an
# encryption key, a kind (vector search or not) and the standby setting share these OCUs.
SERVERLESS_MIN_OCUS = {True: 2.0, False: 1.0}

# Bedrock embedding models search() can embed a question with: model ID -> (request format, default dimensions,
# dimensions it can return, USD per million input tokens, name). us-east-1 on-demand list prices from the AWS Price
# List API (the AmazonBedrock and AmazonBedrockFoundationModels offer files) on 2026-10-05. Any other model works
# through search(embed=your_function) or search(vector=[...]).
EMBEDDING_MODELS: dict[str, tuple[str, int, tuple[int, ...], float, str]] = {
    "amazon.titan-embed-text-v2:0": ("titan-v2", 1024, (256, 512, 1024), 0.02, "Titan Text Embeddings V2"),
    "amazon.titan-embed-text-v1": ("titan", 1536, (1536,), 0.10, "Titan Text Embeddings G1"),
    "amazon.titan-embed-image-v1": ("titan-image", 1024, (256, 384, 1024), 0.80, "Titan Multimodal Embeddings G1"),
    "cohere.embed-english-v3": ("cohere", 1024, (1024,), 0.10, "Cohere Embed English v3"),
    "cohere.embed-multilingual-v3": ("cohere", 1024, (1024,), 0.10, "Cohere Embed Multilingual v3"),
    "cohere.embed-v4:0": ("cohere-v4", 1536, (256, 512, 1024, 1536), 0.12, "Cohere Embed v4"),
}

_EMBEDDING_ALIASES = {
    "titan": "amazon.titan-embed-text-v2:0",
    "titan-v2": "amazon.titan-embed-text-v2:0",
    "titan-v1": "amazon.titan-embed-text-v1",
    "titan-multimodal": "amazon.titan-embed-image-v1",
    "cohere": "cohere.embed-english-v3",
    "cohere-english": "cohere.embed-english-v3",
    "cohere-multilingual": "cohere.embed-multilingual-v3",
    "cohere-v4": "cohere.embed-v4:0",
}

_USUAL_MODEL = "amazon.titan-embed-text-v2:0"


def usual_model(dimension: int | None) -> str:
    """
    The model a question is embedded with when none is named: Titan Text Embeddings V2 for the sizes it makes (256, 512
    and 1,024 dimensions), '' for any other, where guessing would compare vectors from two different models.
    """
    return _USUAL_MODEL if dimension in EMBEDDING_MODELS[_USUAL_MODEL][2] else ""
