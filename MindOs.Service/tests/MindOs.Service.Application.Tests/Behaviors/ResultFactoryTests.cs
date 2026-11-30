using MindOs.Service.Application.Behaviors;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Tests.Behaviors;

/// <summary>
/// Covers building a failed result of a type known only as a generic parameter.
/// </summary>
/// <remarks>
/// A pipeline behaviour is generic over its response type, so short-circuiting
/// means constructing a type it cannot name. The reflective step is cached per
/// response type, which makes "does the cache return the right closed type on
/// the second call" a real question rather than a theoretical one.
/// </remarks>
public sealed class ResultFactoryTests
{
    private static readonly DomainError SampleError =
        DomainError.Validation("sample.invalid", "Sample is invalid.");

    [Fact]
    public void Builds_a_non_generic_failure()
    {
        var result = ResultFactory.Failure<Result>(SampleError);

        result.IsFailure.ShouldBeTrue();
        result.Error.ShouldBe(SampleError);
    }

    [Fact]
    public void Builds_a_closed_generic_failure()
    {
        var result = ResultFactory.Failure<Result<string>>(SampleError);

        result.ShouldBeOfType<Result<string>>();
        result.IsFailure.ShouldBeTrue();
        result.Error.Code.ShouldBe("sample.invalid");
    }

    [Fact]
    public void Different_value_types_get_their_own_closed_type()
    {
        // The factory caches one delegate per response type. Two different
        // ones must not share it — which a cache keyed carelessly would do.
        var text = ResultFactory.Failure<Result<string>>(SampleError);
        var number = ResultFactory.Failure<Result<int>>(SampleError);

        text.ShouldBeOfType<Result<string>>();
        number.ShouldBeOfType<Result<int>>();
    }

    [Fact]
    public void The_cached_delegate_is_reused_correctly()
    {
        // Second and third calls go through the cache rather than rebuilding.
        var first = ResultFactory.Failure<Result<Guid>>(SampleError);
        var second = ResultFactory.Failure<Result<Guid>>(SampleError);

        first.ShouldBeOfType<Result<Guid>>();
        second.ShouldBeOfType<Result<Guid>>();
        second.Error.ShouldBe(SampleError);
    }

    [Fact]
    public void Reading_the_value_of_a_failure_throws()
    {
        var result = ResultFactory.Failure<Result<string>>(SampleError);

        // Reading a value that was never produced is a programming error, so
        // it fails loudly rather than returning null.
        Should.Throw<InvalidOperationException>(() => result.Value);
    }
}
