"""
How a question is turned into a vector (opensearch/embeddings.py), pure: each Bedrock model family's request and answer,
and the vectors a caller may pass instead.
"""

from __future__ import annotations

import pytest

from aws_analyzer.opensearch.embeddings import _as_vector, _embedding_from, _embedding_request, _embedding_style


@pytest.mark.parametrize(("model", "style"), [
    ("amazon.titan-embed-text-v2:0", "titan-v2"), ("us.cohere.embed-v4:0", "cohere-v4"),
    ("amazon.titan-embed-text-v1:2:8k", "titan"), ("cohere.embed-english-v3:0:512", "cohere"),
    ("arn:aws:bedrock:us-east-1:1:provisioned-model/amazon.titan-embed-image-v1", "titan-image"),
])
def test_a_models_family_is_told_from_its_id(model, style):
    assert _embedding_style(model) == style


def test_a_model_it_doesnt_know_says_what_to_pass_instead():
    with pytest.raises(ValueError, match="embed=your_function"):
        _embedding_style("acme.embed-1")


@pytest.mark.parametrize(("style", "sized", "plain"), [
    ("titan-v2", {"inputText": "hi", "dimensions": 256}, {"inputText": "hi"}),
    ("titan-image", {"inputText": "hi", "embeddingConfig": {"outputEmbeddingLength": 256}}, {"inputText": "hi"}),
    ("cohere", {"texts": ["hi"], "input_type": "search_query"}, {"texts": ["hi"], "input_type": "search_query"}),
    ("titan", {"inputText": "hi"}, {"inputText": "hi"}),
])
def test_a_size_is_asked_only_of_a_model_that_takes_one(style, sized, plain):
    assert _embedding_request(style, "hi", 256) == sized
    assert _embedding_request(style, "hi", None) == plain


def test_cohere_v4_is_asked_for_floats_of_the_size():
    assert _embedding_request("cohere-v4", "hi", 512)["output_dimension"] == 512
    assert _embedding_request("cohere-v4", "hi", None)["embedding_types"] == ["float"]


@pytest.mark.parametrize("answer", [
    {"embedding": [0.1, 0.2]}, {"embeddings": [[0.1, 0.2]]}, {"embeddings": {"float": [[0.1, 0.2]]}},
    {"embeddingsByType": {"float": [0.1, 0.2]}},
])
def test_the_vector_is_found_in_each_familys_answer(answer):
    assert _embedding_from(answer) == [0.1, 0.2]


def test_an_answer_without_a_vector_is_an_error():
    with pytest.raises(ValueError, match="holds no vector"):
        _embedding_from({"message": "no"})


class _Array:
    """
    What a numpy array offers here, without numpy.
    """

    def tolist(self) -> list[list[float]]:
        return [[1, 2]]


@pytest.mark.parametrize("given", [[1, 2], (1.0, 2.0), ["1", "2"], [[1, 2]], _Array()])
def test_a_vector_is_taken_in_any_shape_it_comes(given):
    assert _as_vector(given) == [1.0, 2.0]


@pytest.mark.parametrize(("given", "words"), [
    ([], "empty"), ("ab", "list of numbers"), (3, "list of numbers"), (None, "list of numbers"),
])
def test_what_isnt_a_vector_is_refused_in_words(given, words):
    with pytest.raises(ValueError, match=words):
        _as_vector(given)
