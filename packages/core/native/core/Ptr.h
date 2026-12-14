//
// Copyright (c) 2008-2020 the Urho3D project.
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.
//

#pragma once

#include <cassert>
#include <cstddef>
#include <utility>


/// Reference count structure.
struct RefCount
{
    /// Construct.
    RefCount() :
        refs_(0),
        weakRefs_(0)
    {
    }

    /// Destruct.
    ~RefCount()
    {
        // Set reference counts below zero to fire asserts if this object is still accessed
        refs_ = -1;
        weakRefs_ = -1;
    }

    /// Reference count. If below zero, the object has been destroyed.
    int refs_;
    /// Weak reference count.
    int weakRefs_;
};

/// Base class for intrusively reference-counted objects. These are noncopyable and non-assignable.
class RefCounted
{
public:
    /// Construct. Allocate the reference count structure and set an initial self weak reference.
    RefCounted();
    /// Destruct. Mark as expired and also delete the reference count structure if no outside weak references exist.
    virtual ~RefCounted();

    /// Prevent copy construction.
    RefCounted(const RefCounted& rhs) = delete;
    /// Prevent assignment.
    RefCounted& operator =(const RefCounted& rhs) = delete;

    /// Increment reference count. Can also be called outside of a SharedPtr for traditional reference counting.
    /// @manualbind
    void addRef();
    /// Decrement reference count and delete self if no more references. Can also be called outside of a SharedPtr for traditional reference counting.
    /// @manualbind
    void releaseRef();
    /// Return reference count.
    /// @property
    int refs() const;
    /// Return weak reference count.
    /// @property
    int weakRefs() const;

    /// Return pointer to the reference count structure.
    RefCount* refCountPtr() { return refCount_; }

    static int totalCount();

private:
    /// Pointer to the reference count structure.
    RefCount* refCount_;
};

/// Shared pointer template class with intrusive reference counting.
template <class T> class SharedPtr
{
public:
    /// Construct a null shared pointer.
    SharedPtr() noexcept :
        ptr_(nullptr)
    {
    }

    /// Construct a null shared pointer.
    SharedPtr(std::nullptr_t) noexcept :     // NOLINT(google-explicit-constructor)
        ptr_(nullptr)
    {
    }

    /// Copy-construct from another shared pointer.
    SharedPtr(const SharedPtr<T>& rhs) noexcept :
        ptr_(rhs.ptr_)
    {
        addRef();
    }

    /// Move-construct from another shared pointer.
    SharedPtr(SharedPtr<T>&& rhs) noexcept :
        ptr_(rhs.ptr_)
    {
        rhs.ptr_ = nullptr;
    }

    /// Copy-construct from another shared pointer allowing implicit upcasting.
    template <class U> SharedPtr(const SharedPtr<U>& rhs) noexcept :    // NOLINT(google-explicit-constructor)
        ptr_(rhs.ptr_)
    {
        addRef();
    }

    /// Construct from a raw pointer.
    explicit SharedPtr(T* ptr) noexcept :
        ptr_(ptr)
    {
        addRef();
    }

    /// Destruct. Release the object reference.
    ~SharedPtr() noexcept
    {
        releaseRef();
    }

    /// Assign from another shared pointer.
    SharedPtr<T>& operator =(const SharedPtr<T>& rhs)
    {
        if (ptr_ == rhs.ptr_)
            return *this;

        SharedPtr<T> copy(rhs);
        swap(copy);

        return *this;
    }

    /// Move-assign from another shared pointer.
    SharedPtr<T>& operator =(SharedPtr<T>&& rhs)
    {
        SharedPtr<T> copy(std::move(rhs));
        swap(copy);

        return *this;
    }

    /// Assign from another shared pointer allowing implicit upcasting.
    template <class U> SharedPtr<T>& operator =(const SharedPtr<U>& rhs)
    {
        if (ptr_ == rhs.ptr_)
            return *this;

        SharedPtr<T> copy(rhs);
        swap(copy);

        return *this;
    }

    /// Assign from a raw pointer.
    SharedPtr<T>& operator =(T* ptr)
    {
        if (ptr_ == ptr)
            return *this;

        SharedPtr<T> copy(ptr);
        swap(copy);

        return *this;
    }

    /// Point to the object.
    T* operator ->() const
    {
        assert(ptr_);
        return ptr_;
    }

    /// Dereference the object.
    T& operator *() const
    {
        assert(ptr_);
        return *ptr_;
    }

    /// Subscript the object if applicable.
    T& operator [](int index)
    {
        assert(ptr_);
        return ptr_[index];
    }

    /// Test for less than with another shared pointer.
    template <class U> bool operator <(const SharedPtr<U>& rhs) const { return ptr_ < rhs.ptr_; }

    /// Test for equality with another shared pointer.
    template <class U> bool operator ==(const SharedPtr<U>& rhs) const { return ptr_ == rhs.ptr_; }

    /// Test for inequality with another shared pointer.
    template <class U> bool operator !=(const SharedPtr<U>& rhs) const { return ptr_ != rhs.ptr_; }

    /// Convert to a raw pointer.
    operator T*() const { return ptr_; }    // NOLINT(google-explicit-constructor)

    /// Swap with another SharedPtr.
    void swap(SharedPtr<T>& rhs) { swap(ptr_, rhs.ptr_); }

    /// Reset with another pointer.
    void reset(T* ptr = nullptr)
    {
        SharedPtr<T> copy(ptr);
        swap(copy);
    }

    /// Detach without destroying the object even if the refcount goes zero. To be used for scripting language interoperation.
    T* detach()
    {
        T* ptr = ptr_;
        if (ptr_)
        {
            RefCount* refCount = refCountPtr();
            ++refCount->refs_; // 2 refs
            reset(); // 1 ref
            --refCount->refs_; // 0 refs
        }
        return ptr;
    }

    /// Perform a static cast from a shared pointer of another type.
    template <class U> void staticCast(const SharedPtr<U>& rhs)
    {
        SharedPtr<T> copy(static_cast<T*>(rhs.get()));
        swap(copy);
    }

    /// Perform a dynamic cast from a shared pointer of another type.
    template <class U> void dynamicCast(const SharedPtr<U>& rhs)
    {
        SharedPtr<T> copy(dynamic_cast<T*>(rhs.get()));
        swap(copy);
    }

    /// Check if the pointer is null.
    bool null() const { return ptr_ == 0; }

    /// Check if the pointer is not null.
    bool notNull() const { return ptr_ != nullptr; }

    /// Return the raw pointer.
    T* get() const { return ptr_; }

    /// Return the object's reference count, or 0 if the pointer is null.
    int refs() const { return ptr_ ? ptr_->refs() : 0; }

    /// Return the object's weak reference count, or 0 if the pointer is null.
    int weakRefs() const { return ptr_ ? ptr_->weakRefs() : 0; }

    /// Return pointer to the RefCount structure.
    RefCount* refCountPtr() const { return ptr_ ? ptr_->refCountPtr() : nullptr; }

    /// Return hash value for HashSet & HashMap.
    unsigned toHash() const { return (unsigned)((size_t)ptr_ / sizeof(T)); }

    /// Swap two values.
    template <class V> static inline void swap(V& first, V& second)
    {
        V temp = first;
        first = second;
        second = temp;
    }

private:
    template <class U> friend class SharedPtr;

    /// Add a reference to the object pointed to.
    void addRef()
    {
        if (ptr_)
            ptr_->addRef();
    }

    /// Release the object reference and delete it if necessary.
    void releaseRef()
    {
        if (ptr_)
        {
            ptr_->releaseRef();
            ptr_ = nullptr;
        }
    }

    /// Pointer to the object.
    T* ptr_;
};

/// Perform a static cast from one shared pointer type to another.
template <class T, class U> SharedPtr<T> staticCast(const SharedPtr<U>& ptr)
{
    SharedPtr<T> ret;
    ret.staticCast(ptr);
    return ret;
}

/// Perform a dynamic cast from one weak pointer type to another.
template <class T, class U> SharedPtr<T> dynamicCast(const SharedPtr<U>& ptr)
{
    SharedPtr<T> ret;
    ret.dynamicCast(ptr);
    return ret;
}

/// Weak pointer template class with intrusive reference counting. Does not keep the object pointed to alive.
template <class T> class WeakPtr
{
public:
    /// Construct a null weak pointer.
    WeakPtr() noexcept :
        ptr_(nullptr),
        refCount_(nullptr)
    {
    }

    /// Construct a null weak pointer.
    WeakPtr(std::nullptr_t) noexcept :   // NOLINT(google-explicit-constructor)
        ptr_(nullptr),
        refCount_(nullptr)
    {
    }

    /// Copy-construct from another weak pointer.
    WeakPtr(const WeakPtr<T>& rhs) noexcept :
        ptr_(rhs.ptr_),
        refCount_(rhs.refCount_)
    {
        addRef();
    }

    /// Move-construct from another weak pointer.
    WeakPtr(WeakPtr<T>&& rhs) noexcept :
        ptr_(rhs.ptr_),
        refCount_(rhs.refCount_)
    {
        rhs.ptr_ = nullptr;
        rhs.refCount_ = nullptr;
    }

    /// Copy-construct from another weak pointer allowing implicit upcasting.
    template <class U> WeakPtr(const WeakPtr<U>& rhs) noexcept :   // NOLINT(google-explicit-constructor)
        ptr_(rhs.ptr_),
        refCount_(rhs.refCount_)
    {
        addRef();
    }

    /// Construct from a shared pointer.
    WeakPtr(const SharedPtr<T>& rhs) noexcept : // NOLINT(google-explicit-constructor)
        ptr_(rhs.get()),
        refCount_(rhs.refCountPtr())
    {
        addRef();
    }

    /// Construct from a raw pointer.
    explicit WeakPtr(T* ptr) noexcept :
        ptr_(ptr),
        refCount_(ptr ? ptr->refCountPtr() : nullptr)
    {
        addRef();
    }

    /// Destruct. Release the weak reference to the object.
    ~WeakPtr() noexcept
    {
        releaseRef();
    }

    /// Assign from a shared pointer.
    WeakPtr<T>& operator =(const SharedPtr<T>& rhs)
    {
        if (ptr_ == rhs.get() && refCount_ == rhs.refCountPtr())
            return *this;

        WeakPtr<T> copy(rhs);
        swap(copy);

        return *this;
    }

    /// Assign from a weak pointer.
    WeakPtr<T>& operator =(const WeakPtr<T>& rhs)
    {
        if (ptr_ == rhs.ptr_ && refCount_ == rhs.refCount_)
            return *this;

        WeakPtr<T> copy(rhs);
        swap(copy);

        return *this;
    }

    /// Move-assign from another weak pointer.
    WeakPtr<T>& operator =(WeakPtr<T>&& rhs)
    {
        WeakPtr<T> copy(std::move(rhs));
        swap(copy);

        return *this;
    }

    /// Assign from another weak pointer allowing implicit upcasting.
    template <class U> WeakPtr<T>& operator =(const WeakPtr<U>& rhs)
    {
        if (ptr_ == rhs.ptr_ && refCount_ == rhs.refCount_)
            return *this;

        releaseRef();
        ptr_ = rhs.ptr_;
        refCount_ = rhs.refCount_;
        addRef();

        return *this;
    }

    /// Assign from a raw pointer.
    WeakPtr<T>& operator =(T* ptr)
    {
        RefCount* refCount = ptr ? ptr->refCountPtr() : nullptr;

        if (ptr_ == ptr && refCount_ == refCount)
            return *this;

        releaseRef();
        ptr_ = ptr;
        refCount_ = refCount;
        addRef();

        return *this;
    }

    /// Convert to a shared pointer. If expired, return a null shared pointer.
    SharedPtr<T> lock() const
    {
        if (expired())
            return SharedPtr<T>();
        else
            return SharedPtr<T>(ptr_);
    }

    /// Return raw pointer. If expired, return null.
    T* get() const
    {
        return expired() ? nullptr : ptr_;
    }

    /// Point to the object.
    T* operator ->() const
    {
        T* rawPtr = get();
        assert(rawPtr);
        return rawPtr;
    }

    /// Dereference the object.
    T& operator *() const
    {
        T* rawPtr = get();
        assert(rawPtr);
        return *rawPtr;
    }

    /// Subscript the object if applicable.
    T& operator [](int index)
    {
        T* rawPtr = get();
        assert(rawPtr);
        return (*rawPtr)[index];
    }

    /// Test for equality with another weak pointer.
    template <class U> bool operator ==(const WeakPtr<U>& rhs) const { return ptr_ == rhs.ptr_ && refCount_ == rhs.refCount_; }

    /// Test for inequality with another weak pointer.
    template <class U> bool operator !=(const WeakPtr<U>& rhs) const { return ptr_ != rhs.ptr_ || refCount_ != rhs.refCount_; }

    /// Test for less than with another weak pointer.
    template <class U> bool operator <(const WeakPtr<U>& rhs) const { return ptr_ < rhs.ptr_; }

    /// Convert to a raw pointer, null if the object is expired.
    operator T*() const { return get(); }   // NOLINT(google-explicit-constructor)

    /// Swap with another WeakPtr.
    void swap(WeakPtr<T>& rhs)
    {
        std::swap(ptr_, rhs.ptr_);
        std::swap(refCount_, rhs.refCount_);
    }

    /// Reset with another pointer.
    void reset(T* ptr = nullptr)
    {
        WeakPtr<T> copy(ptr);
        swap(copy);
    }

    /// Perform a static cast from a weak pointer of another type.
    template <class U> void staticCast(const WeakPtr<U>& rhs)
    {
        releaseRef();
        ptr_ = static_cast<T*>(rhs.get());
        refCount_ = rhs.refCount_;
        addRef();
    }

    /// Perform a dynamic cast from a weak pointer of another type.
    template <class U> void dynamicCast(const WeakPtr<U>& rhs)
    {
        releaseRef();
        ptr_ = dynamic_cast<T*>(rhs.get());

        if (ptr_)
        {
            refCount_ = rhs.refCount_;
            addRef();
        }
        else
            refCount_ = 0;
    }

    /// Check if the pointer is null.
    bool null() const { return refCount_ == nullptr; }

    /// Check if the pointer is not null.
    bool notNull() const { return refCount_ != nullptr; }

    /// Return the object's reference count, or 0 if null pointer or if object has expired.
    int refs() const { return (refCount_ && refCount_->refs_ >= 0) ? refCount_->refs_ : 0; }

    /// Return the object's weak reference count.
    int weakRefs() const
    {
        if (!expired())
            return ptr_->weakRefs();
        else
            return refCount_ ? refCount_->weakRefs_ : 0;
    }

    /// Return whether the object has expired. If null pointer, always return true.
    bool expired() const { return refCount_ ? refCount_->refs_ < 0 : true; }

    /// Return pointer to the RefCount structure.
    RefCount* refCountPtr() const { return refCount_; }

    /// Return hash value for HashSet & HashMap.
    unsigned toHash() const { return (unsigned)((size_t)ptr_ / sizeof(T)); }

private:
    template <class U> friend class WeakPtr;

    /// Add a weak reference to the object pointed to.
    void addRef()
    {
        if (refCount_)
        {
            assert(refCount_->weakRefs_ >= 0);
            ++(refCount_->weakRefs_);
        }
    }

    /// Release the weak reference. Delete the Refcount structure if necessary.
    void releaseRef()
    {
        if (refCount_)
        {
            assert(refCount_->weakRefs_ > 0);
            --(refCount_->weakRefs_);

            if (expired() && !refCount_->weakRefs_)
                delete refCount_;
        }

        ptr_ = nullptr;
        refCount_ = nullptr;
    }

    /// Pointer to the object.
    T* ptr_;
    /// Pointer to the RefCount structure.
    RefCount* refCount_;
};

/// Perform a static cast from one weak pointer type to another.
template <class T, class U> WeakPtr<T> staticCast(const WeakPtr<U>& ptr)
{
    WeakPtr<T> ret;
    ret.staticCast(ptr);
    return ret;
}

/// Perform a dynamic cast from one weak pointer type to another.
template <class T, class U> WeakPtr<T> dynamicCast(const WeakPtr<U>& ptr)
{
    WeakPtr<T> ret;
    ret.dynamicCast(ptr);
    return ret;
}

/// Delete object of type T. T must be complete. See boost::checked_delete.
template<class T> inline void checkedDelete(T* x)
{
    // intentionally complex - simplification causes regressions
    using type_must_be_complete = char[sizeof(T) ? 1 : -1];
    (void) sizeof(type_must_be_complete);
    delete x;
}

/// Unique pointer template class.
template <class T> class UniquePtr
{
public:
    /// Construct empty.
    UniquePtr() : ptr_(nullptr) { }

    /// Construct from pointer.
    explicit UniquePtr(T* ptr) : ptr_(ptr) { }

    /// Prevent copy construction.
    UniquePtr(const UniquePtr&) = delete;
    /// Prevent assignment.
    UniquePtr& operator=(const UniquePtr&) = delete;

    /// Assign from pointer.
    UniquePtr& operator = (T* ptr)
    {
        reset(ptr);
        return *this;
    }

    /// Construct empty.
    UniquePtr(std::nullptr_t) { }   // NOLINT(google-explicit-constructor)

    /// Move-construct from UniquePtr.
    UniquePtr(UniquePtr&& up) noexcept :
        ptr_(up.detach()) {}

    /// Move-assign from UniquePtr.
    UniquePtr& operator =(UniquePtr&& up) noexcept
    {
        reset(up.detach());
        return *this;
    }

    /// Point to the object.
    T* operator ->() const
    {
        assert(ptr_);
        return ptr_;
    }

    /// Dereference the object.
    T& operator *() const
    {
        assert(ptr_);
        return *ptr_;
    }

    /// Test for less than with another unique pointer.
    template <class U>
    bool operator <(const UniquePtr<U>& rhs) const { return ptr_ < rhs.ptr_; }

    /// Test for equality with another unique pointer.
    template <class U>
    bool operator ==(const UniquePtr<U>& rhs) const { return ptr_ == rhs.ptr_; }

    /// Test for inequality with another unique pointer.
    template <class U>
    bool operator !=(const UniquePtr<U>& rhs) const { return ptr_ != rhs.ptr_; }

    /// Cast pointer to bool.
    operator bool() const { return !!ptr_; }    // NOLINT(google-explicit-constructor)

    /// Swap with another UniquePtr.
    void swap(UniquePtr& up) { swap(ptr_, up.ptr_); }

    /// Detach pointer from UniquePtr without destroying.
    T* detach()
    {
        T* ptr = ptr_;
        ptr_ = nullptr;
        return ptr;
    }

    /// Check if the pointer is null.
    bool null() const { return ptr_ == 0; }

    /// Check if the pointer is not null.
    bool notNull() const { return ptr_ != 0; }

    /// Return the raw pointer.
    T* get() const { return ptr_; }

    /// Reset.
    void reset(T* ptr = nullptr)
    {
        checkedDelete(ptr_);
        ptr_ = ptr;
    }

    /// Return hash value for HashSet & HashMap.
    unsigned toHash() const { return (unsigned)((size_t)ptr_ / sizeof(T)); }

    /// Destruct.
    ~UniquePtr()
    {
        reset();
    }

private:
    T* ptr_;

};

/// Swap two UniquePtr-s.
template <class T> void swap(UniquePtr<T>& first, UniquePtr<T>& second)
{
    first.swap(second);
}

/// Construct UniquePtr.
template <class T, class ... Args> UniquePtr<T> makeUnique(Args && ... args)
{
    return UniquePtr<T>(new T(std::forward<Args>(args)...));
}

/// Construct SharedPtr.
template <class T, class ... Args> SharedPtr<T> makeShared(Args && ... args)
{
    return SharedPtr<T>(new T(std::forward<Args>(args)...));
}
